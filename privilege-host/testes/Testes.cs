using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Nexo.PrivilegeHost;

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
