/*
 * A casca que muda os ajustes do Linux como administrador (v0.11.21, itens 13 e 18). É um texto fixo, entregue ao
 * `sh -c` pelo pkexec; quem conversa com ela é electron/linux/mesa.cjs. Cada pedido é uma linha, e cada linha tem
 * uma resposta:
 *
 *   guarda <arquivo>        anota o valor de agora, sem mudar nada     → ok <valor>
 *   poe <arquivo> <valor>   anota (na primeira vez) e muda             → ok <valor lido de volta>
 *   zram <disco> <tipo>     troca a compressão, religando a memória    → ok <tipo lido de volta>
 *   fica <arquivo>          a mudança continua depois, e no reinício   → ok
 *   solta <arquivo>         fica como está, mas só até reiniciar       → ok
 *   zramfica <disco> <fica|solta>  a compressão de agora continua     → ok
 *                           com "fica", também depois de reiniciar, se quem monta o zram no início é o zram-generator
 *   fila, avisos, eco…      os da placa de rede (linux/mesa-casca-rede.cjs)
 *   volta                   devolve tudo o que não "fica"              → ok
 *
 * Só os arquivos da lista `serve` podem ser tocados. Quando a entrada acaba (o Nexo fechou, caiu ou foi encerrado), ela
 * devolve tudo sozinha e sai. As anotações moram em /run: se nem isso der tempo, a próxima abertura devolve primeiro, e
 * um reinício do PC limpa tudo de qualquer jeito.
 *
 * O Linux recusa zerar o zram enquanto alguém o tem aberto, e o udev abre todo disco que acabou de mudar: `livra` espera
 * até 5 s. Se nem assim, nada foi zerado, e basta religar.
 */
'use strict';

const { PEDIDOS, REDE } = require('./mesa-casca-rede.cjs');

const ANOTACOES = '/run/nexo-mesa';
const GUARDADO = '/etc/tmpfiles.d/nexo-ajustes.conf';
/** Lida depois da receita da pessoa ou da distribuição, e só diz o tipo da compressão. */
const RECEITA_DO_ZRAM = '/etc/systemd/zram-generator.conf.d/99-nexo.conf';

const CASCA = String.raw`
set -u; umask 077; PATH=/usr/sbin:/usr/bin:/sbin:/bin; LC_ALL=C; export PATH LC_ALL
D=${ANOTACOES}; C=${GUARDADO}; R=${RECEITA_DO_ZRAM}
serve() {
  case $1 in *..*|*[!A-Za-z0-9_/.-]*) return 1;; esac
  case $1 in
    /sys/devices/system/cpu/cpufreq/policy[0-9]*/scaling_governor|/sys/devices/system/cpu/cpufreq/policy[0-9]*/energy_performance_preference) ;;
    /sys/block/[a-z]*/queue/scheduler|/sys/kernel/mm/lru_gen/enabled|/proc/sys/vm/page-cluster) ;;
    *) return 1;;
  esac
  [ -f "$1" ]
}
le() {
  v=$(cat "$1" 2>/dev/null) || return 1
  case $v in *\[*\]*) v=${'$'}{v#*\[}; v=${'$'}{v%%\]*};; esac
  printf %s "$v"
}
nome() { printf %s "$1" | tr / '!'; }
anota() {
  n=$(nome "$1"); [ -e "$D/v/$n" ] && return 0
  le "$1" > "$D/v/$n" || { rm -f "$D/v/$n"; return 1; }
  printf '%s\n' "$1" >> "$D/ordem"
}
escreve() { printf %s "$2" 2>/dev/null > "$1"; } 2>/dev/null
campo() { set -- $(grep "^/dev/$1[[:space:]]" /proc/swaps) - - - - -; printf '%s %s' "$4" "$5"; }
livra() { # disco
  i=0
  until echo 1 > "/sys/block/$1/reset"; do i=$((i + 1)); [ $i -lt 50 ] || return 1; sleep 0.1; done
} 2>/dev/null
religa() { # disco prioridade descarte
  if [ "$2" -ge 0 ] 2>/dev/null; then p="-p $2"; else p=; fi
  [ "$3" = 1 ] && p="$p -d"
  swapon $p "/dev/$1" >/dev/null 2>&1
}
monta() { # disco tipo tamanho limite prioridade descarte
  z=/sys/block/$1
  livra "$1" || return 1
  escreve "$z/comp_algorithm" "$2"; feito=$?
  escreve "$z/disksize" "$3" || return 1
  [ "$4" = 0 ] || escreve "$z/mem_limit" "$4"
  mkswap "/dev/$1" >/dev/null 2>&1 || return 1
  religa "$1" "$5" "$6" || return 1
  return $feito
}
troca() { # disco tipo
  case $1 in zram[0-9]|zram[0-9][0-9]) ;; *) echo fora; return 1;; esac
  case $2 in ''|*[!a-z0-9-]*) echo fora; return 1;; esac
  z=/sys/block/$1
  agora=$(le "$z/comp_algorithm") || { echo sumiu; return 1; }
  [ "$agora" = "$2" ] && return 0
  set -- "$1" "$2" $(campo "$1")
  [ "$3" != - ] || { echo desligada; return 1; }
  livre=$(sed -n 's/^MemAvailable: *\([0-9]*\).*/\1/p' /proc/meminfo)
  [ "$livre" -gt $(( $3 * 2 + 262144 )) ] || { echo memoria; return 1; }
  tam=$(cat "$z/disksize"); lim=$(awk '{print $4}' "$z/mm_stat"); d=0
  systemctl show "dev-$1.swap" -p Options --value 2>/dev/null | grep -q discard && d=1
  [ -e "$D/zram" ] || printf '%s\n' "$1 $agora $tam $lim $4 $d" > "$D/zram"
  swapoff "/dev/$1" 2>/dev/null || { echo ocupada; return 1; }
  livra "$1" || { religa "$1" "$4" "$d" && echo ocupada || echo perdida; return 1; }
  monta "$1" "$2" "$tam" "$lim" "$4" "$d" && return 0
  swapoff "/dev/$1" 2>/dev/null
  monta "$1" "$agora" "$tam" "$lim" "$4" "$d" || { echo perdida; return 1; }
  echo recusou; return 1
}
zramfica() { # disco fica|solta
  rm -f "$D/zram" "$R"; rmdir "${'$'}{R%/*}" 2>/dev/null
  case $1:$2 in zram[0-9]:fica|zram[0-9][0-9]:fica) ;; *) return 0;; esac
  [ -e "/run/systemd/generator/dev-$1.swap" ] || return 0
  [ -d "${'$'}{R%/*}" ] || { mkdir -p "${'$'}{R%/*}" && chmod 755 "${'$'}{R%/*}"; }
  printf '# Nexo Device Care\n[%s]\ncompression-algorithm = %s\n' "$1" "$(le "/sys/block/$1/comp_algorithm")" > "$R" && chmod 644 "$R"
}
${REDE}
pendente() { for n in ordem zram fila avisos envio; do [ -e "$D/$n" ] && return 0; done; return 1; }
volta() {
  ruim=0; volta_rede || ruim=1
  if [ -e "$D/ordem" ]; then
    while read -r f; do
      serve "$f" || continue
      v=$(cat "$D/v/$(nome "$f")"); escreve "$f" "$v"
      l=$(le "$f"); [ "$l" = "$v" ] || { ruim=1; printf '%s\n' "$f" >&2; }
    done < "$D/ordem"
  fi
  if [ -e "$D/zram" ]; then
    read -r z a t l p d < "$D/zram"
    case $z in zram[0-9]*) if grep -q "^/dev/$z[[:space:]]" /proc/swaps; then troca "$z" "$a" >&2 || ruim=1; else monta "$z" "$a" "$t" "$l" "$p" "$d" || ruim=1; fi;; esac
  fi
  [ $ruim = 0 ] && { rm -rf "$D/v" "$D/ordem" "$D/zram"; mkdir "$D/v"; }
  return $ruim
}
sem_linha() { [ -e "$C" ] || return 0; grep -vF "w $1 " "$C" > "$C.nexo"; if grep -q '^w ' "$C.nexo"; then mv "$C.nexo" "$C"; else rm -f "$C.nexo" "$C"; fi; }
esquece() { rm -f "$D/v/$(nome "$1")"; [ -e "$D/ordem" ] && { grep -vxF "$1" "$D/ordem" > "$D/o"; mv "$D/o" "$D/ordem"; }; return 0; }
fica() {
  v=$(le "$1") || return 1
  mkdir -p /etc/tmpfiles.d; sem_linha "$1"
  [ -e "$C" ] || printf '# Nexo Device Care\n' > "$C"
  printf 'w %s - - - - %s\n' "$1" "$v" >> "$C" && chmod 644 "$C" && esquece "$1"
}
if [ -e "$D/pid" ] && grep -q nexo-mesa "/proc/$(cat "$D/pid")/cmdline" 2>/dev/null; then echo ocupada; exit 3; fi
mkdir -p "$D/v" && echo $$ > "$D/pid" || { echo erro; exit 4; }
pendente && volta
fim() { trap '' INT TERM HUP; volta; rm -f "$D/pid"; pendente || rm -rf "$D"; exit 0; }
trap fim INT TERM HUP
echo pronta
while read -r c a b e resto; do
  case $c in
    guarda|poe|fica|solta) serve "$a" || { echo 'erro fora'; continue; };;
  esac
  case $c in
    guarda) if anota "$a"; then echo "ok $(le "$a")"; else echo 'erro leitura'; fi;;
    poe)
      case $b in ''|*[!a-z0-9_-]*) echo 'erro fora'; continue;; esac
      if ! anota "$a"; then echo 'erro leitura'; elif escreve "$a" "$b"; then echo "ok $(le "$a")"; else echo 'erro recusou'; fi;;
    zram) if m=$(troca "$a" "$b"); then echo "ok $(le "/sys/block/$a/comp_algorithm")"; else echo "erro $m"; fi;;
    zramfica) if zramfica "$a" "$b"; then echo ok; else echo 'erro gravar'; fi;;
${PEDIDOS}
    fica) if fica "$a"; then echo ok; else echo 'erro gravar'; fi;;
    solta) sem_linha "$a"; esquece "$a"; echo ok;;
    volta) if volta; then echo ok; else echo 'erro voltar'; fi;;
    *) echo 'erro fora';;
  esac
done
fim
`;

module.exports = { CASCA, ANOTACOES, GUARDADO, RECEITA_DO_ZRAM };
