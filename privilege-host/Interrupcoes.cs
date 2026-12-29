using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using Nexo.SensorHost;

namespace Nexo.PrivilegeHost;

/*
 * Grava e devolve como a placa de vídeo, a rede e o som interno chamam o processador (v0.11.21, item 16). Os valores são
 * lidos e devolvidos com o tipo e os bytes que tinham. O aparelho não é reiniciado: a mudança vale no próximo início do
 * Windows. Antes de cada mudança, a volta fica na guarda (GuardaDasInterrupcoes.cs), que o serviço confere ao abrir.
 */
internal static class Interrupcoes
{
    private const string Marca = "Interrupcoes", DesteInicio = "NesteInicio";
    private const uint REG_BINARY = 3, REG_DWORD = 4;
    private const int ERROR_FILE_NOT_FOUND = 2, ERROR_MORE_DATA = 234, MaxBytes = 128;
    private const int IrqPolicySpecifiedProcessors = 4;
    private static readonly Lock Trava = new();

    /// <summary>Aplica ou devolve um passo. Aplicando, responde com a volta, que o app guarda no Diário.</summary>
    public static JsonObject? Um(Interrupcao passo)
    {
        lock (Trava)
        {
            using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            GuardaDasInterrupcoes guarda = Lida(hklm);
            if (passo.De is { } volta)
            {
                Devolver(hklm, passo.Aparelho, passo.Parte, volta);
                guarda.Esquecer(passo.Aparelho, passo.Parte);
                Guardar(hklm, guarda);
                return null;
            }
            Dictionary<string, ValorCru> novos = Novos(passo);
            Volta antes = guarda.Anotar(passo.Aparelho, passo.Parte, Agora(hklm, passo.Aparelho, passo.Parte));
            Marcar(hklm);
            Guardar(hklm, guarda); // antes de gravar: se o PC cair no meio, a volta já está combinada
            try { Gravar(hklm, passo.Aparelho, passo.Parte, novos); }
            catch
            {
                Devolver(hklm, passo.Aparelho, passo.Parte, antes);
                guarda.Esquecer(passo.Aparelho, passo.Parte);
                Guardar(hklm, guarda);
                throw;
            }
            return antes.Json();
        }
    }

    /// <summary>{ action: status | confirm | seen } → { ok, boots, waiting, returned }.</summary>
    public static JsonObject Pedir(JsonObject args)
    {
        lock (Trava)
        {
            using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            GuardaDasInterrupcoes guarda = Lida(hklm);
            bool feito = true;
            switch ((string?)args["action"])
            {
                case "status": break;
                case "confirm": feito = guarda.Confirmar(); Guardar(hklm, guarda); break;
                case "seen": guarda.Vistas(); Guardar(hklm, guarda); break;
                default: throw new ArgumentException("ação inválida");
            }
            JsonObject estado = guarda.Estado();
            estado["ok"] = feito;
            return estado;
        }
    }

    /// <summary>O serviço abriu junto com o Windows: conta este início e devolve o que ninguém confirmou.</summary>
    public static void Abrir(ILogger log)
    {
        lock (Trava)
        {
            using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            GuardaDasInterrupcoes guarda = Lida(hklm);
            if (guarda.Vazia) return;
            bool devolver = guarda.Abriu(MesmoInicio(hklm));
            Marcar(hklm);
            Guardar(hklm, guarda);
            if (!devolver) return;
            foreach (GuardaDasInterrupcoes.Espera espera in guarda.Esperando.ToArray())
            {
                try
                {
                    Devolver(hklm, espera.Aparelho, espera.Parte, espera.Volta);
                    guarda.Devolvida(espera);
                    log.LogWarning("interrupções: {Aparelho} ({Parte}) voltou como era, porque ninguém confirmou que o PC abriu bem", espera.Aparelho, espera.Parte);
                }
                catch (Exception erro) { log.LogError("interrupções: {Aparelho} não voltou: {Erro}", espera.Aparelho, erro.Message); }
            }
            Guardar(hklm, guarda);
        }
    }

    public static void Fechar()
    {
        lock (Trava)
        {
            using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            GuardaDasInterrupcoes guarda = Lida(hklm);
            if (guarda.Esperando.Count == 0) return;
            guarda.Fechou();
            Guardar(hklm, guarda);
        }
    }

    /// <summary>O que gravar neste aparelho, conferido agora no Windows. Um pedido que não cabe nele é recusado.</summary>
    private static Dictionary<string, ValorCru> Novos(Interrupcao passo)
    {
        AparelhoPci aparelho = AparelhosPci.Um(passo.Aparelho) ?? throw new InvalidOperationException("o aparelho não está no PC, ou não é placa de vídeo, rede nem som");
        if (passo.Parte == Interrupcao.Msi)
        {
            if (!aparelho.AceitaMensagem) throw new InvalidOperationException("a placa não sabe usar mensagens");
            if (aparelho.PorMensagem != false) throw new InvalidOperationException("a placa já usa mensagens");
            return new() { ["MSISupported"] = new ValorCru(REG_DWORD, BitConverter.GetBytes(1)) };
        }
        if (aparelho.Tipo != "video") throw new InvalidOperationException("os núcleos só mudam na placa de vídeo");
        byte[] mascara = NucleosDaPlaca.Escolher(NucleosDoPc.Ler()) ?? throw new InvalidOperationException("este processador não tem núcleos para separar");
        return new() { ["DevicePolicy"] = new ValorCru(REG_DWORD, BitConverter.GetBytes(IrqPolicySpecifiedProcessors)), ["AssignmentSetOverride"] = new ValorCru(REG_BINARY, mascara) };
    }

    // ---- As chaves do aparelho ----
    private static string DoAparelho(string aparelho) => $@"{AparelhosPci.Enumeracao}\{aparelho}\Device Parameters";
    private static string DaParte(string parte) => parte == Interrupcao.Msi ? AparelhosPci.Mensagens : AparelhosPci.Afinidade;

    private static Volta Agora(RegistryKey hklm, string aparelho, string parte)
    {
        using RegistryKey parametros = hklm.OpenSubKey(DoAparelho(aparelho)) ?? throw new InvalidOperationException("o aparelho não tem a chave de ajustes");
        using RegistryKey? gerencia = parametros.OpenSubKey("Interrupt Management"), chave = gerencia?.OpenSubKey(DaParte(parte));
        int chaves = (gerencia is null ? 0 : 1) + (chave is null ? 0 : 1);
        return new Volta(chaves, Interrupcao.Nomes(parte).ToDictionary(nome => nome, nome => chave is null ? null : LerCru(chave.Handle, nome)));
    }

    private static void Gravar(RegistryKey hklm, string aparelho, string parte, Dictionary<string, ValorCru> valores)
    {
        using RegistryKey parametros = hklm.OpenSubKey(DoAparelho(aparelho), true) ?? throw new InvalidOperationException("o aparelho não tem a chave de ajustes");
        using RegistryKey chave = parametros.CreateSubKey($@"Interrupt Management\{DaParte(parte)}", true);
        foreach ((string nome, ValorCru valor) in valores)
        {
            GravarCru(chave.Handle, nome, valor);
            if (LerCru(chave.Handle, nome) is not { } lido || lido.Tipo != valor.Tipo || !lido.Bytes.AsSpan().SequenceEqual(valor.Bytes)) throw new InvalidOperationException($"{nome} não ficou gravado");
        }
    }

    /// <summary>Devolve valor por valor e apaga só as chaves que o Nexo criou. O aparelho saiu do PC: não há o que devolver.</summary>
    private static void Devolver(RegistryKey hklm, string aparelho, string parte, Volta volta)
    {
        using RegistryKey? parametros = hklm.OpenSubKey(DoAparelho(aparelho), true);
        if (parametros is null) return;
        using (RegistryKey? chave = volta.Valores.Values.Any(v => v is not null) ? parametros.CreateSubKey($@"Interrupt Management\{DaParte(parte)}", true) : parametros.OpenSubKey($@"Interrupt Management\{DaParte(parte)}", true))
        {
            if (chave is null) return;
            foreach ((string nome, ValorCru? valor) in volta.Valores)
                if (valor is null) chave.DeleteValue(nome, false);
                else GravarCru(chave.Handle, nome, valor);
        }
        if (volta.Chaves < 2) ApagarSeVazia(parametros, $@"Interrupt Management\{DaParte(parte)}");
        if (volta.Chaves < 1) ApagarSeVazia(parametros, "Interrupt Management");
    }

    private static void ApagarSeVazia(RegistryKey parametros, string nome)
    {
        using (RegistryKey? chave = parametros.OpenSubKey(nome))
            if (chave is null || chave.ValueCount > 0 || chave.SubKeyCount > 0) return;
        parametros.DeleteSubKey(nome, false);
    }

    // ---- A guarda ----
    private static GuardaDasInterrupcoes Lida(RegistryKey hklm)
    {
        using RegistryKey? raiz = hklm.OpenSubKey(Instalacao.Raiz);
        return GuardaDasInterrupcoes.Ler(raiz?.GetValue(Marca) as string);
    }

    private static void Guardar(RegistryKey hklm, GuardaDasInterrupcoes guarda)
    {
        using RegistryKey raiz = hklm.CreateSubKey(Instalacao.Raiz, true);
        if (guarda.Vazia) raiz.DeleteValue(Marca, false);
        else raiz.SetValue(Marca, guarda.Texto(), RegistryValueKind.String);
        raiz.Flush(); // no disco já: a mudança que vem depois pode derrubar o PC
    }

    /// <summary>Uma chave que o Windows apaga ao reiniciar: enquanto ela existe, ainda é o mesmo início.</summary>
    private static void Marcar(RegistryKey hklm)
    {
        using RegistryKey raiz = hklm.CreateSubKey(Instalacao.Raiz, true);
        raiz.CreateSubKey(DesteInicio, true, RegistryOptions.Volatile).Dispose();
    }

    private static bool MesmoInicio(RegistryKey hklm)
    {
        using RegistryKey? marca = hklm.OpenSubKey($@"{Instalacao.Raiz}\{DesteInicio}");
        return marca is not null;
    }

    // ---- Valores com tipo e bytes ----
    private static ValorCru? LerCru(SafeRegistryHandle chave, string nome)
    {
        var bytes = new byte[MaxBytes];
        uint tamanho = MaxBytes;
        int codigo = RegQueryValueExW(chave, nome, 0, out uint tipo, bytes, ref tamanho);
        if (codigo == ERROR_FILE_NOT_FOUND) return null;
        if (codigo == ERROR_MORE_DATA) throw new InvalidOperationException($"{nome} é maior do que o esperado");
        return codigo == 0 ? new ValorCru(tipo, bytes[..(int)tamanho]) : throw new Win32Exception(codigo);
    }

    private static void GravarCru(SafeRegistryHandle chave, string nome, ValorCru valor)
    {
        int codigo = RegSetValueExW(chave, nome, 0, valor.Tipo, valor.Bytes, (uint)valor.Bytes.Length);
        if (codigo != 0) throw new Win32Exception(codigo);
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int RegQueryValueExW(SafeRegistryHandle key, string name, nint reserved, out uint type, [Out] byte[] data, ref uint size);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int RegSetValueExW(SafeRegistryHandle key, string name, uint reserved, uint type, byte[] data, uint size);
}
