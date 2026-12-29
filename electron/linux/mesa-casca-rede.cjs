/*
 * A parte da casca que mexe na placa de rede (v0.11.21, item 24). Entra no texto de linux/mesa-casca.cjs, com as mesmas
 * regras: uma linha por pedido, e o que não "fica" volta quando a entrada acaba. Nada daqui passa do próximo reinício.
 *
 *   fila <placa> <kbit>             o envio sai por uma fila organizada, neste limite  → ok cake | ok fq_codel
 *   filafica                        a fila continua depois de fechar                   → ok
 *   filasai <placa>                 tira a fila, se for a do Nexo                      → ok
 *   avisos <placa> <on|off> <µs>    quanto a placa espera antes de avisar que chegou   → ok <on|off>/<µs> lido de volta
 *   avisosfica                      a espera de agora continua depois de fechar        → ok
 *   envio <jeito>                   quem dita o ritmo de tudo o que este PC envia      → ok <jeito lido de volta>
 *   enviofica                       o jeito de agora continua depois de fechar         → ok
 *   eco <endereço>                  150 idas e voltas até o roteador, em 3 s           → ok <metade>/<95%>/<respostas>, em ms
 *
 * A fila leva a marca do Nexo (4e58:, "NX"). A do Linux é sempre 0:, e volta sozinha quando a nossa sai; qualquer outra foi
 * alguém que pôs, e o Nexo não toca. Sem o CAKE no sistema, o mesmo limite vem do HTB com o fq_codel dentro.
 */
'use strict';

const REDE = String.raw`
placa() { case $1 in ''|.*|*[!A-Za-z0-9_.-]*) return 1;; esac; [ -e "/sys/class/net/$1" ]; }
numero() { case $1 in ''|*[!0-9]*) return 1;; esac; [ ${'$'}{#1} -le 9 ]; }
raiz() { tc qdisc show dev "$1" | sed -n 's/^qdisc [a-z0-9_]* \([0-9a-f]*\): .*root.*/\1/p' | head -n 1; }
cake() { tc qdisc replace dev "$1" root handle 4e58: cake bandwidth "$2"kbit && echo cake; } 2>/dev/null
htb() {
  tc qdisc replace dev "$1" root handle 4e58: htb default 1 && tc class replace dev "$1" parent 4e58: classid 4e58:1 htb rate "$2"kbit &&
    tc qdisc replace dev "$1" parent 4e58:1 fq_codel && echo fq_codel
} 2>/dev/null
filasai() {
  placa "$1" || return 0
  [ "$(raiz "$1")" = 4e58 ] || return 0
  tc qdisc del dev "$1" root 2>/dev/null; [ "$(raiz "$1")" != 4e58 ]
}
fila() {
  placa "$1" && numero "$2" && [ "$2" -ge 100 ] || { echo fora; return 1; }
  [ "$(raiz "$1")" = 0 ] || { echo alguem; return 1; }
  printf '%s\n' "$1" > "$D/fila"
  cake "$1" "$2" && return 0
  filasai "$1"; htb "$1" "$2" && return 0
  filasai "$1" && rm -f "$D/fila"; echo recusou; return 1
}
espera() { ethtool -c "$1" 2>/dev/null | awk '/^Adaptive RX:/ {a=$3} /^rx-usecs:/ {u=$2} END {if (u ~ /^[0-9]+$/) print (a == "on" ? "on" : "off") "/" u}'; }
esperar() {
  ethtool -C "$1" adaptive-rx off; ethtool -C "$1" rx-usecs "$3"
  [ "$2" = off ] || ethtool -C "$1" adaptive-rx on
  lido=$(espera "$1"); [ "$2" = on ] && [ "${'$'}{lido%/*}" = on ] || [ "$lido" = "$2/$3" ]
} >/dev/null 2>&1
avisos() {
  placa "$1" && numero "$3" || { echo fora; return 1; }
  case $2 in on|off) ;; *) echo fora; return 1;; esac
  era=$(espera "$1"); [ -n "$era" ] || { echo leitura; return 1; }
  [ -e "$D/avisos" ] || printf '%s %s %s\n' "$1" "${'$'}{era%/*}" "${'$'}{era#*/}" > "$D/avisos"
  esperar "$1" "$2" "$3" && espera "$1" || { echo recusou; return 1; }
}
eco() {
  case $1 in ''|*[!0-9a-f.:]*) echo fora; return 1;; esac
  ping -n -i 0.02 -c 150 -W 1 "$1" 2>/dev/null | sed -n 's/.*time=\([0-9.]*\) ms.*/\1/p' | sort -n |
    awk '{v[NR]=$1} END {if (NR < 100) {print "sem-resposta"; exit 1} print v[int((NR + 1) / 2)] "/" v[int(NR * 0.95)] "/" NR}'
}
RITMO=/proc/sys/net/ipv4/tcp_congestion_control
ritmo() { printf %s "$1" > "$RITMO"; [ "$(cat "$RITMO")" = "$1" ]; } 2>/dev/null
envio() {
  case $1 in ''|*[!a-z0-9_]*) echo fora; return 1;; esac
  [ -e "$D/envio" ] || cat "$RITMO" > "$D/envio" || { rm -f "$D/envio"; echo leitura; return 1; }
  ritmo "$1" && echo "$1" || { echo recusou; return 1; }
}
volta_rede() {
  mal=0
  [ -e "$D/envio" ] && { read -r t < "$D/envio"; if ritmo "$t"; then rm -f "$D/envio"; else mal=1; fi; }
  [ -e "$D/fila" ] && { read -r p < "$D/fila"; if filasai "$p"; then rm -f "$D/fila"; else mal=1; fi; }
  [ -e "$D/avisos" ] && { read -r p l u < "$D/avisos"; if ! placa "$p" || esperar "$p" "$l" "$u"; then rm -f "$D/avisos"; else mal=1; fi; }
  return $mal
}`;

const PEDIDOS = String.raw`    fila) if m=$(fila "$a" "$b"); then echo "ok $m"; else echo "erro $m"; fi;;
    filafica) rm -f "$D/fila"; echo ok;;
    filasai) if filasai "$a"; then echo ok; else echo 'erro voltar'; fi;;
    avisos) if m=$(avisos "$a" "$b" "$e"); then echo "ok $m"; else echo "erro $m"; fi;;
    avisosfica) rm -f "$D/avisos"; echo ok;;
    envio) if m=$(envio "$a"); then echo "ok $m"; else echo "erro $m"; fi;;
    enviofica) rm -f "$D/envio"; echo ok;;
    eco) if m=$(eco "$a"); then echo "ok $m"; else echo "erro $m"; fi;;`;

module.exports = { PEDIDOS, REDE };
