using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Nexo.PrivilegeHost;
using Nexo.SensorHost;

/*
 * O serviço sem o Windows, por stdin/stdout: a 1ª linha que sai é a chave pública; depois vem o aperto de mão de verdade
 * e cada pedido é conferido pelo catálogo de verdade, mas nada é gravado (a resposta diz o que seria).
 */
using var identidade = ECDsa.Create(ECCurve.NamedCurves.nistP256);
Console.WriteLine(Convert.ToBase64String(Protocolo.Ponto(identidade.ExportParameters(false).Q)));
Catalogo catalogo = Catalogo.Embutido();
try
{
    (Protocolo conversa, string resposta) = Protocolo.Aceitar(Console.ReadLine()!, identidade, "teste");
    Console.WriteLine(resposta);
    while (Console.ReadLine() is { } linha)
    {
        JsonObject pedido = JsonNode.Parse(conversa.Abrir(linha))!.AsObject();
        JsonObject dados = pedido["args"]!.AsObject();
        JsonObject saida;
        try
        {
            JsonNode feito = (string?)pedido["verb"] switch
            {
                "registry-set" => new JsonArray([.. catalogo.Ler(dados).SelectMany(a => a.Valores).Select(v => (JsonNode)$"{v.Chave}|{v.Nome}|{v.Dado ?? "apagar"}")]),
                "optimizer-set" => new JsonArray([.. catalogo.Passos.Ler(dados).Select(passo => (JsonNode)(passo is ItemDoInicio { Dado: { } dado } item ? $"{item.Id} {item.Chave}|{item.Nome}|{Convert.ToHexString(dado)}" : passo.ToString()))]),
                "net-dns" => Catalogo.LerDns(dados).ToString(),
                "restore-point" => Catalogo.LerDescricao(dados),
                "crash-dumps" => (JsonNode?)Despejo.Ler(Convert.FromBase64String((string)dados["dmp"]!)) ?? "nada",
                "power-requests" => new JsonArray([.. PedidosDeEnergia.Ler((string)dados["texto"]!).Select(nome => (JsonNode)nome)]),
                "boot-events" => EventoDeInicio.Ler((string)dados["xml"]!),
                "stutter-watch" => Travadas(dados),
                "memory-standby" => ContaDeMemoria.Precisa((long)dados["total"]!, (long)dados["livre"]!, (long)dados["espera"]!),
                "gpu-fans" => PlacaFalsa.Rodar(dados),
                "usb-porta" => PortaUsb.Ler(Convert.FromHexString((string)dados["hex"]!)).ToString(),
                _ => throw new ArgumentException("verbo desconhecido")
            };
            saida = new JsonObject { ["ok"] = true, ["result"] = new JsonObject { ["feito"] = feito } };
        }
        catch (ArgumentException erro) { saida = new JsonObject { ["ok"] = false, ["error"] = erro.Message }; }
        Console.WriteLine(conversa.Fechar(saida.ToJsonString()));
    }
    return 0;
}
catch (Exception erro) when (erro is CryptographicException or FormatException) { Console.WriteLine($"RECUSADO {erro.Message}"); return 3; }

/* Os eventos como o Windows os entrega: { jogo, eventos: [[fonte, id ou código, versão, hora, núcleo, pid, linha, hex]…], desde, ate }. O relógio dos eventos anda de 1 em 1 µs. */
static JsonNode Travadas(JsonObject dados)
{
    var instante = new Instante(1_000_000, endereco => endereco switch { >= 0x2000 and < 0x3000 => "nvlddmkm.sys", >= 0x1000 and < 0x2000 => "ndis.sys", >= 0x3000 and < 0x4000 => "USBXHCI.SYS", _ => null }) { Jogo = (uint)dados["jogo"]! };
    instante.Acertar(0, 1_000_000);
    foreach (JsonNode? evento in dados["eventos"]!.AsArray())
    {
        JsonArray e = evento!.AsArray();
        uint fonte = Convert.ToUInt32((string)e[0]!, 16);
        byte[] bytes = Convert.FromHexString((string)e[7]!);
        if ((bool)dados["nucleo"]!) instante.DoNucleo(fonte, (int)e[1]!, (long)e[3]!, (int)e[4]!, bytes);
        else instante.DaParte(fonte, (int)e[1]!, (int)e[2]!, (long)e[3]!, (uint)e[5]!, (uint)e[6]!, bytes);
    }
    return instante.Ler((long?)dados["desde"] ?? 0, (long)dados["ate"]!);
}
