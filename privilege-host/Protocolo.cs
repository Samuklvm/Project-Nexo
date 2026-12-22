using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Nexo.PrivilegeHost;

/*
 * A conversa com o app, uma linha JSON por mensagem (o outro lado é electron/broker/conversa.cjs):
 *  1. app → serviço: { v, pub, nonce }            chave ECDH P-256 nova a cada conexão
 *  2. serviço → app: { v, pub, nonce, sig, host } a assinatura prova que quem responde é o serviço instalado
 *  3. app ↔ serviço: { n, body, mac }             HMAC-SHA256 do corpo, com contador (nada repetido ou trocado)
 *
 * O que isto garante: o app fala com o serviço de verdade, e uma mensagem alterada ou repetida é recusada.
 * O que isto NÃO garante: que o cliente é o Nexo. Quem confere isso é Cliente.cs, pelo processo do outro lado.
 */
internal sealed class Protocolo
{
    internal const int Versao = 1;
    private static readonly byte[] Contexto = Encoding.UTF8.GetBytes("nexo-broker-v1");
    private readonly byte[] _chave;
    private long _recebidas;
    private long _enviadas;

    private Protocolo(byte[] chave) => _chave = chave;

    /// <summary>Responde ao aperto de mão. Uma mensagem malformada lança e a conexão é fechada.</summary>
    public static (Protocolo Conversa, string Resposta) Aceitar(string linha, ECDsa identidade, string versaoDoServico)
    {
        JsonObject ola = JsonNode.Parse(linha)?.AsObject() ?? throw new FormatException("aperto de mão vazio");
        if ((int?)ola["v"] != Versao) throw new FormatException("versão do protocolo diferente");
        byte[] pubApp = Bytes(ola["pub"], 65);
        byte[] nonceApp = Bytes(ola["nonce"], 32);
        if (pubApp[0] != 4) throw new FormatException("chave em formato desconhecido");

        using var minha = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        // Importar um ponto fora da curva lança: não existe chave "quase válida".
        using var dele = ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = pubApp[1..33], Y = pubApp[33..65] } });
        byte[] segredo = minha.DeriveRawSecretAgreement(dele.PublicKey);
        byte[] pub = Ponto(minha.ExportParameters(false).Q);
        byte[] nonce = RandomNumberGenerator.GetBytes(32);
        byte[] chave = HKDF.DeriveKey(HashAlgorithmName.SHA256, segredo, 32, [.. nonceApp, .. nonce], Contexto);
        CryptographicOperations.ZeroMemory(segredo);
        byte[] assinatura = identidade.SignData([.. Contexto, .. pubApp, .. nonceApp, .. pub, .. nonce], HashAlgorithmName.SHA256);
        var resposta = new JsonObject
        {
            ["v"] = Versao, ["pub"] = Convert.ToBase64String(pub), ["nonce"] = Convert.ToBase64String(nonce),
            ["sig"] = Convert.ToBase64String(assinatura), ["host"] = versaoDoServico
        };
        return (new Protocolo(chave), resposta.ToJsonString());
    }

    /// <summary>Confere o contador e o HMAC e devolve o corpo.</summary>
    public string Abrir(string linha)
    {
        JsonObject envelope = JsonNode.Parse(linha)?.AsObject() ?? throw new FormatException("mensagem vazia");
        long n = (long?)envelope["n"] ?? 0;
        string corpo = (string?)envelope["body"] ?? throw new FormatException("mensagem sem corpo");
        if (n != _recebidas + 1) throw new CryptographicException("mensagem repetida ou fora de ordem");
        if (!CryptographicOperations.FixedTimeEquals(Mac('c', n, corpo), Bytes(envelope["mac"], 32))) throw new CryptographicException("mensagem alterada");
        _recebidas = n;
        return corpo;
    }

    public string Fechar(string corpo)
    {
        long n = ++_enviadas;
        return JsonSerializer.Serialize(new { n, body = corpo, mac = Convert.ToBase64String(Mac('s', n, corpo)) });
    }

    /// <summary>'c' = do cliente, 's' = do serviço: uma resposta nunca vale como pedido.</summary>
    private byte[] Mac(char lado, long n, string corpo) => HMACSHA256.HashData(_chave, Encoding.UTF8.GetBytes($"{lado}|{n}|{corpo}"));

    internal static byte[] Ponto(ECPoint q) => [4, .. q.X!, .. q.Y!];

    private static byte[] Bytes(JsonNode? node, int tamanho)
    {
        byte[] bytes = Convert.FromBase64String((string?)node ?? "");
        return bytes.Length == tamanho ? bytes : throw new FormatException("campo com tamanho errado");
    }
}
