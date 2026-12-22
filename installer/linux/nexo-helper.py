#!/usr/bin/python3 -I
# -*- coding: utf-8 -*-
"""
Ajudante do Nexo no Linux (0.11.18, fatia 18.3c): a única parte do Nexo que roda como root, e só no pacote .deb.

O systemd abre um processo por conexão no /run/nexo-helper.sock (nexo-helper.socket) e fecha no fim: nada fica ligado.
Um pedido por conexão, uma linha JSON para cada lado:
  {"v":1,"verbo":"status"}                    -> {"ok":true,"autorizado":true}
  {"v":1,"verbo":"trim","montagem":"/"}       -> {"ok":true,"bytes":123}
  recusa ou falha                             -> {"ok":false,"motivo":"autorizacao"}

Quem pediu é lido do kernel (SO_PEERCRED), nunca do pedido: o processo tem que ser o Nexo instalado, e o polkit decide
se aquela pessoa pode (50-nexo-care.rules). Não abre programas a pedido de ninguém: o TRIM é uma chamada do kernel
(FITRIM) numa montagem que já existe. Fechar a conexão para o trabalho.
"""
import fcntl
import json
import os
import re
import socket
import struct
import subprocess
import sys
import threading

APP = '/opt/Nexo Device Care/nexo-device-care'
PKCHECK = '/usr/bin/pkcheck'
ACAO = 'com.samuklvm.nexo.trim'
MAX_PEDIDO = 4096
ESPERA_PEDIDO_S = 5
ESPERA_POLKIT_S = 20
FITRIM = 0xC0185879  # _IOWR('X', 121, struct fstrim_range)
TUDO = 0xFFFFFFFFFFFFFFFF
# Sistemas de arquivos de disco com TRIM. O FUSE comum fica de fora: quem monta é a própria pessoa.
COM_TRIM = {'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs', 'ntfs3', 'vfat', 'exfat', 'bcachefs', 'jfs'}


class Recusa(Exception):
    """O motivo vai para o app como código; o texto para a pessoa é escrito lá."""


def quem_pediu(conexao):
    tamanho = struct.calcsize('3i')
    pid, uid, _gid = struct.unpack('3i', conexao.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, tamanho))
    if pid <= 0:
        raise Recusa('processo')
    return pid, uid


def inicio(pid):
    """Hora de início do processo (campo 22 do stat): separa o processo certo de outro que herdou o número."""
    with open(f'/proc/{pid}/stat', encoding='utf-8', errors='replace') as arquivo:
        return int(arquivo.read().rpartition(')')[2].split()[19])


def conferir_programa(pid):
    """O executável de quem pediu é o Nexo instalado pelo pacote. Devolve o início do processo."""
    try:
        antes = inicio(pid)
        executavel = os.readlink(f'/proc/{pid}/exe')
        if executavel != APP or inicio(pid) != antes:
            raise Recusa('programa')
        return antes
    except (OSError, ValueError, IndexError) as erro:
        raise Recusa('processo') from erro


def autorizado(pid, comeco, uid):
    """O polkit decide sem abrir janela: sem um "sim" direto, o app segue pelo pkexec, que pede a senha."""
    comando = [PKCHECK, '--action-id', ACAO, '--process', f'{pid},{comeco},{uid}']
    try:
        fim = subprocess.run(comando, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             timeout=ESPERA_POLKIT_S, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return fim.returncode == 0


def montagens():
    """{id da montagem: (ponto, tipo)}, do próprio kernel."""
    lidas = {}
    with open('/proc/self/mountinfo', encoding='utf-8', errors='surrogateescape') as arquivo:
        for linha in arquivo:
            campos = linha.split()
            ponto = re.sub(r'\\([0-7]{3})', lambda m: chr(int(m.group(1), 8)), campos[4])
            lidas[int(campos[0])] = (ponto, campos[campos.index('-') + 1])
    return lidas


def id_da_montagem(descritor):
    with open(f'/proc/self/fdinfo/{descritor}', encoding='utf-8') as arquivo:
        for linha in arquivo:
            if linha.startswith('mnt_id:'):
                return int(linha.split()[1])
    raise Recusa('montagem')


def trim(montagem):
    if not isinstance(montagem, str) or not montagem.startswith('/') or '\0' in montagem:
        raise Recusa('montagem')
    if not any(ponto == montagem and tipo in COM_TRIM for ponto, tipo in montagens().values()):
        raise Recusa('montagem')
    try:
        descritor = os.open(montagem, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    except (OSError, ValueError) as erro:
        raise Recusa('montagem') from erro
    try:
        # O que abriu é mesmo aquela montagem (e não outra coisa posta no caminho entre a lista e a abertura).
        if montagens().get(id_da_montagem(descritor), ('', ''))[0] != montagem:
            raise Recusa('montagem')
        faixa = bytearray(struct.pack('=QQQ', 0, TUDO, 0))
        fcntl.ioctl(descritor, FITRIM, faixa)
        return {'bytes': struct.unpack('=QQQ', faixa)[1]}
    except OSError as erro:
        raise Recusa('sem-trim') from erro
    finally:
        os.close(descritor)


def ler_pedido(conexao):
    conexao.settimeout(ESPERA_PEDIDO_S)
    dados = b''
    try:
        while b'\n' not in dados:
            parte = conexao.recv(MAX_PEDIDO)
            dados += parte
            if not parte or len(dados) > MAX_PEDIDO:
                raise Recusa('pedido')
        pedido = json.loads(dados.partition(b'\n')[0].decode('utf-8'))
    except (OSError, ValueError, RecursionError) as erro:
        raise Recusa('pedido') from erro
    finally:
        conexao.settimeout(None)
    if not isinstance(pedido, dict) or pedido.get('v') != 1 or pedido.get('verbo') not in ('status', 'trim'):
        raise Recusa('pedido')
    return pedido


def parar_se_fechar(conexao):
    """O app fechou a conexão (a pessoa voltou, ou o app saiu): o processo morre e o kernel larga o TRIM."""
    def vigiar():
        try:
            conexao.recv(1)
        except OSError:
            pass
        os._exit(1)
    threading.Thread(target=vigiar, daemon=True).start()


def atender(conexao):
    try:
        pid, uid = quem_pediu(conexao)
        comeco = conferir_programa(pid)
        pedido = ler_pedido(conexao)
        pode = autorizado(pid, comeco, uid)
        if pedido['verbo'] == 'status':
            return {'ok': True, 'autorizado': pode}
        if not pode:
            raise Recusa('autorizacao')
        parar_se_fechar(conexao)
        return {'ok': True, **trim(pedido.get('montagem'))}
    except Recusa as recusa:
        return {'ok': False, 'motivo': str(recusa)}


def main():
    conexao = socket.socket(fileno=os.dup(0))
    resposta = atender(conexao)
    try:
        conexao.sendall(json.dumps(resposta).encode('utf-8') + b'\n')
    except OSError:
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
