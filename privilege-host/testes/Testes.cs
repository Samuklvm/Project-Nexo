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
                "optimizer-set" => new JsonArray([.. catalogo.Passos.Ler(dados).Select(passo => (JsonNode)Escrito(passo))]),
                "net-dns" => Catalogo.LerDns(dados).ToString(),
                "restore-point" => Catalogo.LerDescricao(dados),
                "crash-dumps" => (JsonNode?)Despejo.Ler(Convert.FromBase64String((string)dados["dmp"]!)) ?? "nada",
                "power-requests" => new JsonArray([.. PedidosDeEnergia.Ler((string)dados["texto"]!).Select(nome => (JsonNode)nome)]),
                "boot-events" => EventoDeInicio.Ler((string)dados["xml"]!),
                "stutter-watch" => Travadas(dados),
                "memory-standby" => ContaDeMemoria.Precisa((long)dados["total"]!, (long)dados["livre"]!, (long)dados["espera"]!),
                "gpu-fans" => PlacaFalsa.Rodar(dados),
                "irq-nucleos" => NucleosDaPlaca.Escolher([.. dados["nucleos"]!.AsArray().Select(n => n!.AsArray()).Select(n => new Nucleo(0, (int)n[3]!, (int)n[0]!, (int)n[1]!, 0, (int)n[2]!, false))]) is { } mascara ? Convert.ToHexString(mascara) : "nenhum",
                "irq-guarda" => Guarda(dados),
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

static string Escrito(Passo passo) => passo switch
{
    ItemDoInicio { Dado: { } dado } item => $"{item.Id} {item.Chave}|{item.Nome}|{Convert.ToHexString(dado)}",
    Interrupcao { De: { } volta } i => $"{i.Id} {i.Aparelho} {i.Parte} {volta.Json().ToJsonString()}",
    _ => passo.ToString()
};

/* A guarda das interrupções, passo a passo. Entre um passo e outro ela é escrita e lida de novo, como no Registro. */
static JsonNode Guarda(JsonObject dados)
{
    string? texto = null;
    var saida = new JsonArray();
    foreach (JsonNode? no in dados["passos"]!.AsArray())
    {
        JsonArray passo = no!.AsArray();
        GuardaDasInterrupcoes guarda = GuardaDasInterrupcoes.Ler(texto);
        JsonNode? feito = null;
        Interrupcao Alvo() => Interrupcao.Ler("c1", (string)passo[1]!, (string)passo[2]!, passo.Count > 3 ? passo[3] : null);
        switch ((string)passo[0]!)
        {
            case "anotar": feito = guarda.Anotar(Alvo().Aparelho, Alvo().Parte, Alvo().De!).Json(); break;
            case "esquecer": guarda.Esquecer(Alvo().Aparelho, Alvo().Parte); break;
            case "abriu":
                bool devolver = guarda.Abriu((bool)passo[1]!);
                feito = devolver;
                if (devolver) foreach (GuardaDasInterrupcoes.Espera espera in guarda.Esperando.ToArray()) guarda.Devolvida(espera);
                break;
            case "fechou": guarda.Fechou(); break;
            case "confirmar": feito = guarda.Confirmar(); break;
            case "vistas": guarda.Vistas(); break;
        }
        texto = guarda.Vazia ? null : guarda.Texto();
        saida.Add(new JsonObject { ["feito"] = feito, ["estado"] = guarda.Estado() });
    }
    return saida;
}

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
