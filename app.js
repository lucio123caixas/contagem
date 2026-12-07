import { SUPABASE_URL } from "./config.js";
import { buscarProdutos, escolherAlternativa, normalizarTexto, resolverPedido } from "./parse-fala.js";
import { gerarCsv } from "./csv.js";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const DEMO = !SUPABASE_URL && LOCAL;
const PREFIXO = DEMO ? "demo:" : "c123:";

const guardar = (k, v) => localStorage.setItem(PREFIXO + k, JSON.stringify(v));
const ler = (k, padrao = null) => {
  try {
    return JSON.parse(localStorage.getItem(PREFIXO + k)) ?? padrao;
  } catch {
    return padrao;
  }
};
// Na demonstração os dados do "servidor" somem ao recarregar; limpa o celular também.
if (DEMO) Object.keys(localStorage).filter((k) => k.startsWith(PREFIXO)).forEach((k) => localStorage.removeItem(k));

const estado = {
  sessao: ler("sessao"),
  funcionario: ler("funcionario"),
  deposito: ler("deposito"),
  produtos: ler("produtos", []),
  atualizadoEm: ler("atualizadoEm"),
  sincronizando: "",
};

/* ---------------- servidor ---------------- */

let demo;
async function chamar(funcao, corpo = {}) {
  if (DEMO) {
    demo ??= import("./demo.js").then((m) => m.criarDemo());
    try {
      return await (await demo)(funcao, corpo, estado.sessao);
    } catch (e) {
      if (e.status === 401 && funcao !== "login") sair();
      throw e;
    }
  }
  let r;
  try {
    r = await fetch(`${SUPABASE_URL}/functions/v1/${funcao}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(estado.sessao && { "x-sessao": estado.sessao }) },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(150000),
    });
  } catch {
    throw Object.assign(new Error("Sem conexão com o servidor."), { status: 0 });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && funcao !== "login") sair();
    throw Object.assign(new Error(j.erro || `Erro ${r.status}`), { status: r.status });
  }
  return j;
}

/* ---------------- utilidades de tela ---------------- */

function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
  return el;
}

const raiz = document.getElementById("app");
let telaAtual = 0;
function mostrar(...nos) {
  telaAtual++;
  raiz.replaceChildren(
    ...(DEMO ? [h("div", { class: "faixa-demo" }, "DEMONSTRAÇÃO: nada vai para o Tiny")] : []),
    ...nos.flat().filter(Boolean),
  );
  window.scrollTo(0, 0);
  return telaAtual;
}

const nf = new Intl.NumberFormat("pt-BR");
const num = (v) => (v === null || v === undefined ? "—" : nf.format(Number(v)));
const sinal = (v) => (v === null || v === undefined ? "—" : (Number(v) > 0 ? "+" : "") + nf.format(Number(v)));
const corDif = (v) => (Number(v) > 0 ? "mais" : Number(v) < 0 ? "menos" : "igual");
const hora = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const diaDe = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const novoId = () => crypto.randomUUID();
const lerQtd = (s) => {
  const limpo = String(s).replace(/[.\s]/g, "");
  return /^\d{1,8}$/.test(limpo) ? Number(limpo) : null;
};

function topo(titulo, voltar) {
  return h(
    "header",
    {},
    voltar ? h("button", { class: "voltar", onclick: voltar, "aria-label": "Voltar" }, "←") : null,
    h("div", {}, h("strong", {}, titulo), h("small", {}, estado.funcionario?.nome ?? "")),
    h("button", { class: "voltar", onclick: sair }, "Sair"),
  );
}

/* ---------------- login ---------------- */

function sair() {
  ultimoUsado = null;
  estado.sessao = estado.funcionario = estado.deposito = null;
  ["sessao", "funcionario", "deposito"].forEach((k) => localStorage.removeItem(PREFIXO + k));
  telaLogin();
}

function telaLogin(mensagem = "") {
  let pin = "";
  let enviando = false;
  const pontos = h("div", { class: "pontos", "aria-live": "polite" });
  const aviso = h("p", { class: "erro", role: "alert" }, mensagem);
  const pintar = () =>
    pontos.replaceChildren(...[0, 1, 2, 3].map((i) => h("span", { class: i < pin.length ? "cheio" : "" })));

  async function tecla(t) {
    if (enviando) return;
    if (t === "⌫") pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += t;
    aviso.textContent = "";
    pintar();
    if (pin.length < 4) return;
    enviando = true;
    aviso.textContent = "Entrando…";
    try {
      const r = await chamar("login", { pin });
      estado.sessao = r.token;
      estado.funcionario = r.funcionario;
      guardar("sessao", r.token);
      guardar("funcionario", r.funcionario);
      telaDeposito();
    } catch (e) {
      pin = "";
      pintar();
      aviso.textContent = e.message;
    }
    enviando = false;
  }

  pintar();
  mostrar(
    h("main", { class: "login" },
      h("h1", {}, "Contagem ", h("em", {}, "123 Caixas")),
      h("p", {}, "Digite seu PIN"),
      pontos,
      aviso,
      h("div", { class: "teclado" },
        ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((t) =>
          t ? h("button", { onclick: () => tecla(t), "aria-label": t === "⌫" ? "Apagar" : t }, t) : h("span"),
        ),
      ),
      DEMO ? h("p", { class: "dica" }, "Demonstração: PIN 1111 (Ana) ou 9999 (Lúcio, admin)") : null,
    ),
  );
  document.onkeydown = (e) => {
    if (!pontos.isConnected) return;
    if (/^\d$/.test(e.key)) tecla(e.key);
    else if (e.key === "Backspace") tecla("⌫");
  };
}

/* ---------------- depósito ---------------- */

async function telaDeposito() {
  const lista = h("div", { class: "pilha" }, h("p", {}, "Carregando…"));
  const tela = mostrar(topo("Onde você está contando?"), h("main", {}, lista));
  try {
    const { depositos, funcionario } = await chamar("dados", { acao: "depositos" });
    if (tela !== telaAtual) return;
    estado.funcionario = funcionario;
    guardar("funcionario", funcionario);
    lista.replaceChildren(
      ...depositos.map((d) =>
        h("button", {
          class: "grande principal",
          onclick: () => {
            estado.deposito = d;
            guardar("deposito", d);
            telaContar();
            carregarProdutos();
          },
        }, d.nome, d.tiny_deposito_id ? null : h("small", {}, "sem ID do Tiny — configurar no admin")),
      ),
      funcionario.admin ? h("button", { class: "grande", onclick: telaAdmin }, "Área admin") : "",
    );
  } catch (e) {
    if (tela !== telaAtual) return;
    lista.replaceChildren(h("p", { class: "erro" }, e.message), h("button", { class: "grande", onclick: telaDeposito }, "Tentar de novo"));
  }
}

/* ---------------- produtos ---------------- */

const linhaProdutos = h("p", { class: "dica", "aria-live": "polite" });
function pintarProdutos() {
  linhaProdutos.textContent =
    estado.sincronizando ||
    `${num(estado.produtos.length)} produtos` +
      (estado.atualizadoEm ? ` · atualizados ${new Date(estado.atualizadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "");
}

async function baixarProdutos() {
  const r = await chamar("dados", { acao: "produtos" });
  estado.produtos = r.produtos;
  estado.atualizadoEm = r.atualizadoEm;
  guardar("produtos", r.produtos);
  guardar("atualizadoEm", r.atualizadoEm);
}

async function sincronizar() {
  if (estado.sincronizando) return;
  try {
    let offset = 0;
    do {
      estado.sincronizando = `Atualizando produtos do Tiny… ${offset || ""}`;
      pintarProdutos();
      offset = (await chamar("sync-produtos", { offset })).proximo;
    } while (offset !== null);
    await baixarProdutos();
    estado.sincronizando = "";
    pintarProdutos();
  } catch (e) {
    estado.sincronizando = "";
    linhaProdutos.textContent = `Não atualizou: ${e.message}`;
  }
}

async function carregarProdutos() {
  try {
    await baixarProdutos();
    pintarProdutos();
    const velho = !estado.atualizadoEm || Date.now() - Date.parse(estado.atualizadoEm) > 24 * 3600000;
    if (velho || !estado.produtos.length) await sincronizar();
  } catch {
    pintarProdutos();
  }
}

/* ---------------- contagem ---------------- */

const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
const ERROS_VOZ = {
  "not-allowed": "Microfone bloqueado. Libere nas permissões do site.",
  "no-speech": "Não ouvi nada. Toque e fale de novo.",
  "audio-capture": "Microfone não encontrado.",
  network: "A voz precisa de internet. Digite abaixo.",
};

// Último produto usado: permite dizer só "mais 300". Expira para não pegar o produto errado.
let ultimoUsado = null;
const lembrar = (produto) =>
  (ultimoUsado = { produto, depositoId: estado.deposito.id, funcionarioId: estado.funcionario.id, em: Date.now() });
const produtoAtivo = () =>
  ultimoUsado &&
  ultimoUsado.depositoId === estado.deposito?.id &&
  ultimoUsado.funcionarioId === estado.funcionario?.id &&
  Date.now() - ultimoUsado.em < 15 * 60000
    ? ultimoUsado.produto
    : null;

function interpretar(alternativas) {
  const lido = escolherAlternativa(alternativas, estado.produtos);
  resolver(lido, lido.texto);
}

/** Do que foi dito/digitado até a conferência, passando pela escolha se preciso. */
function resolver(lido, textoFalado) {
  const dados = { codigo: lido.termo.join(" "), quantidade: lido.quantidade, textoFalado };
  if (!estado.produtos.length) return telaContar(dados, "Lista de produtos vazia. Toque em 'Atualizar produtos'.");
  const r = resolverPedido(lido, estado.produtos, produtoAtivo());
  if (r.tipo === "erro") return telaContar(dados, r.mensagem);
  if (r.tipo === "conferir") return telaConferir(r.produto, r.quantidade, textoFalado, r.operacao);
  telaEscolher({ ...dados, quantidade: r.quantidade, operacao: lido.operacao }, r.opcoes);
}
function telaContar(preenchido = {}, mensagem = "") {
  const aviso = h("p", { class: "erro", role: "alert" }, mensagem);
  const ouvido = h("p", { class: "ouvido", "aria-live": "polite" },
    preenchido.textoFalado ? `Ouvi: “${preenchido.textoFalado}”` : "Ex.: “caixa correio 1 zerar” ou “MLT 101 mais 300”");

  let rec = null;
  const mic = h("button", { class: "mic", disabled: !Reconhecimento }, "🎤", h("span", {}, "FALAR"));
  const tela = telaAtual + 1;
  mic.onclick = () => {
    if (rec) return rec.stop();
    aviso.textContent = "";
    rec = new Reconhecimento();
    rec.lang = "pt-BR";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.onresult = (ev) => {
      if (tela !== telaAtual) return;
      const res = ev.results[ev.results.length - 1];
      ouvido.textContent = `Ouvi: “${res[0].transcript}”`;
      if (res.isFinal) interpretar(Array.from(res, (a) => a.transcript));
    };
    rec.onerror = (ev) => {
      if (ev.error !== "aborted") aviso.textContent = ERROS_VOZ[ev.error] ?? `Erro de voz: ${ev.error}`;
    };
    rec.onend = () => {
      rec = null;
      mic.classList.remove("ouvindo");
      mic.lastChild.textContent = "FALAR";
    };
    rec.start();
    mic.classList.add("ouvindo");
    mic.lastChild.textContent = "OUVINDO…";
  };

  const codigo = h("input", { id: "codigo", value: preenchido.codigo ?? "", autocomplete: "off", placeholder: "MLT101" });
  const qtd = h("input", { id: "qtd", value: preenchido.quantidade ?? "", inputMode: "numeric", autocomplete: "off", placeholder: "0" });
  const form = h("form", {
    onsubmit: (e) => {
      e.preventDefault();
      if (qtd.value.trim() && lerQtd(qtd.value) === null) {
        aviso.textContent = "Quantidade deve ser um número inteiro.";
        return;
      }
      // Mantém o que foi falado quando é só uma correção.
      const digitado = codigo.value.trim();
      resolver({
        codigo: digitado,
        termo: normalizarTexto(digitado).match(/[a-z]+|\d+/g) ?? [],
        quantidade: qtd.value.trim() ? lerQtd(qtd.value) : null,
        operacao: null,
        soNumero: null,
      }, preenchido.textoFalado ?? "");
    },
  },
    h("div", { class: "campos" },
      h("label", {}, "Código ou nome", codigo),
      h("label", {}, "Quantidade", qtd),
    ),
    h("button", { class: "grande" }, "CONFERIR"),
  );

  mostrar(
    topo(estado.deposito.nome, telaDeposito),
    h("main", {},
      produtoAtivo()
        ? h("div", { class: "ativo" },
            h("div", {},
              h("small", {}, "Produto atual — diga “mais 300” ou “zerar”"),
              h("strong", {}, produtoAtivo().codigo), " ", produtoAtivo().nome),
            h("button", { onclick: () => ((ultimoUsado = null), telaContar()), "aria-label": "Esquecer produto atual" }, "✕"))
        : null,
      mic,
      Reconhecimento ? null : h("p", { class: "erro" }, "Este navegador não tem reconhecimento de voz. Use o Chrome ou digite."),
      ouvido,
      aviso,
      form,
      h("div", { class: "dupla" },
        h("button", { class: "grande", onclick: telaHistorico }, "Histórico"),
        h("button", { class: "grande", onclick: sincronizar }, "Atualizar produtos"),
      ),
      linhaProdutos,
    ),
  );
  pintarProdutos();
}

function telaEscolher(dados, opcoes) {
  mostrar(
    topo("Qual é o produto?", () => telaContar(dados)),
    h("main", { class: "pilha" },
      h("p", {}, "Você disse ", h("strong", {}, `“${dados.codigo}”`), ". Qual destes?"),
      opcoes.map((p) =>
        h("button", { class: "grande opcao", onclick: () => telaConferir(p, dados.quantidade, dados.textoFalado, dados.operacao) },
          h("strong", {}, p.codigo), h("small", {}, p.nome)),
      ),
      h("button", { class: "grande", onclick: () => telaContar(dados) }, "CORRIGIR"),
    ),
  );
}
/* ---------------- conferência ---------------- */

const ehSoma = (c) => c.operacao === "entrada";
const descrever = (c) => {
  const q = Number(c.quantidade_contada ?? c.quantidade);
  return ehSoma(c) ? `somar +${num(q)}` : q === 0 ? "zerar" : `total ${num(q)}`;
};

function telaConferir(produto, quantidade, textoFalado, operacao = null) {
  const id = novoId();
  const depositoId = estado.deposito.id;
  let info = null;
  let enviando = false;
  // "somar" | "total" | "zerar" | null (ainda não escolhido)
  let modo = operacao === "zerar" || (operacao === null && quantidade === 0) ? "zerar" : operacao;
  let digitado = quantidade ?? "";

  const campo = h("input", {
    class: "contado", inputMode: "numeric", autocomplete: "off", "aria-label": "Quantidade",
    placeholder: "?", oninput: () => ((digitado = campo.value), pintar()),
  });
  const saldo = h("strong", {}, "buscando…");
  const fica = h("strong", {}, "—");
  const dif = h("p", { class: "dica" });
  const alerta = h("div", { class: "alerta", role: "alert", hidden: true });
  const repetida = h("div", { class: "repetida", hidden: true });
  const foto = h("img", { class: "foto", alt: "", hidden: true });
  const aviso = h("p", { class: "erro", role: "alert" });
  const confirmar = h("button", { class: "grande confirmar", disabled: true, onclick: () => enviar() });
  const modos = [["somar", "SOMAR"], ["total", "TOTAL"], ["zerar", "ZERAR"]].map(([valor, rotulo]) =>
    h("button", { type: "button", "data-modo": valor, onclick: () => ((modo = valor), pintar()) }, rotulo),
  );

  const quantidadeAtual = () => (modo === "zerar" ? 0 : lerQtd(campo.value));

  function pintar() {
    campo.value = modo === "zerar" ? "0" : digitado;
    campo.disabled = enviando || modo === "zerar";
    modos.forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.modo === modo);
      b.disabled = enviando;
    });
    const q = quantidadeAtual();
    const s = info?.saldo ?? null;
    const valido = modo !== null && q !== null && !(modo === "somar" && q === 0);
    const depois = !valido ? null : modo === "somar" ? (s === null ? null : s + q) : q;
    fica.textContent = num(depois);
    const d = depois === null || s === null ? null : depois - s;
    dif.textContent = d === null ? "" : `Diferença: ${sinal(d)}`;
    dif.className = `dica ${d === null ? "" : corDif(d)}`;

    const longe = modo === "total" && d !== null && (s === 0 ? d !== 0 : Math.abs(d) / Math.abs(s) > 0.2);
    alerta.hidden = !(longe || modo === "zerar");
    alerta.textContent = modo === "zerar" ? "⚠ Vai ZERAR o estoque deste produto" : "⚠ Confira de novo";

    confirmar.textContent = enviando ? "ENVIANDO…"
      : modo === null ? "ESCOLHA: SOMAR, TOTAL OU ZERAR"
      : modo === "zerar" ? "CONFIRMAR: ZERAR"
      : modo === "somar" ? `CONFIRMAR: SOMAR ${q === null ? "?" : `+${num(q)}`}`
      : `CONFIRMAR: TOTAL ${num(q)}`;
    confirmar.disabled = !info || enviando || !valido;
  }

  function mostrarAnterior(a) {
    const minutos = Math.round((Date.now() - Date.parse(a.criado_em)) / 60000);
    const repetiuSoma = modo === "somar" && ehSoma(a) && Number(a.quantidade_contada) === quantidadeAtual() && minutos < 10;
    repetida.hidden = false;
    repetida.replaceChildren(
      h("strong", {}, "Este produto já foi mexido hoje"),
      h("span", {}, `${hora(a.criado_em)} · ${a.funcionario_nome} · ${descrever(a)} · ${a.status}`),
      a.status === "enviado" ? "" : h("span", { class: "erro" }, "Esse lançamento NÃO foi confirmado: veja o Histórico antes."),
      repetiuSoma ? h("span", { class: "erro" }, `A mesma soma foi feita há ${minutos} min. É outra pilha?`) : "",
    );
  }

  async function enviar() {
    const q = quantidadeAtual();
    if (q === null || modo === null || enviando) return;
    const operacaoFinal = modo === "somar" ? "entrada" : "balanco";
    enviando = true;
    pintar();
    aviso.textContent = "";
    const pedido = {
      id, depositoId, tinyId: produto.tiny_id, quantidade: q, operacao: operacaoFinal, textoFalado,
      contadoEm: new Date().toISOString(),
      confirmaDuplicada: !repetida.hidden,
    };
    const voltar = () => {
      enviando = false;
      pintar();
    };
    try {
      const r = await chamar("lancar-balanco", pedido);
      if (r.duplicada) {
        voltar();
        mostrarAnterior(r.duplicada); // exige um segundo toque
        return;
      }
      lembrar(produto);
      telaResultado(r.contagem);
    } catch (e) {
      if (e.status === 0 || e.status >= 500) {
        // Não chegou (ou não sabemos): guarda no celular e reenvia com o mesmo id.
        guardar("fila", [...ler("fila", []), {
          ...pedido, codigo: produto.codigo, produto_nome: produto.nome, erro: e.message,
          funcionarioId: estado.funcionario.id, funcionario_nome: estado.funcionario.nome,
        }]);
        lembrar(produto);
        telaResultado({
          status: "erro", codigo: produto.codigo, quantidade_contada: q, operacao: operacaoFinal,
          erro: `${e.message} Guardado neste celular: reenvie pelo Histórico. Não repita por voz.`,
        });
      } else {
        voltar();
        aviso.textContent = e.message;
      }
    }
  }

  const tela = mostrar(
    topo("Conferir", () => telaContar()),
    h("main", { class: "conferir" },
      h("div", { class: "produto" }, h("div", { class: "codigo" }, produto.codigo), h("div", {}, produto.nome), foto),
      repetida,
      h("div", { class: "modos", role: "group", "aria-label": "Ação" }, modos),
      h("label", { class: "rotulo" }, "Quantidade", campo),
      h("div", { class: "dupla numeros" },
        h("div", {}, "Saldo no Tiny", saldo),
        h("div", {}, "Vai ficar", fica),
      ),
      dif,
      alerta,
      textoFalado ? h("p", { class: "ouvido" }, `Ouvi: “${textoFalado}”`) : null,
      aviso,
      confirmar,
      h("div", { class: "dupla" },
        h("button", { class: "grande", onclick: () => telaContar({ codigo: produto.codigo, quantidade: lerQtd(campo.value), textoFalado }) }, "CORRIGIR"),
        h("button", { class: "grande cancelar", onclick: () => telaContar() }, "CANCELAR"),
      ),
    ),
  );
  pintar();

  const chegou = (r) => {
    if (tela !== telaAtual) return;
    info = r;
    saldo.textContent = num(r.saldo);
    if (r.erroSaldo) aviso.textContent = `Sem saldo para comparar: ${r.erroSaldo}`;
    if (r.foto) Object.assign(foto, { src: r.foto, hidden: false });
    // Sem "somar" nem "zerar" na fala: o número é o total, a menos que o produto
    // já tenha sido mexido hoje; aí a pessoa precisa dizer o que quer.
    if (modo === null && !r.anterior) modo = "total";
    if (r.anterior) mostrarAnterior(r.anterior);
    pintar();
  };
  chamar("consultar-estoque", { tinyId: produto.tiny_id, depositoId }).then(
    chegou,
    (e) => chegou({ saldo: null, erroSaldo: e.message }),
  );
}

function telaResultado(c) {
  const deu = c.status === "enviado";
  const agora = !deu || c.saldo_antes === null ? null
    : ehSoma(c) ? Number(c.saldo_antes) + Number(c.quantidade_contada) : Number(c.quantidade_contada);
  mostrar(
    h("main", { class: `resultado ${deu ? "ok" : "falhou"}` },
      h("div", { class: "icone" }, deu ? "✓" : "✕"),
      h("h2", {}, deu ? "Lançado no Tiny" : "NÃO foi confirmado"),
      h("p", { class: "codigo" }, c.codigo),
      h("p", {}, descrever(c).toUpperCase()),
      deu ? h("p", { class: "codigo" }, `Estoque agora: ${num(agora)}`) : h("p", {}, c.erro),
      h("button", { class: "grande principal", onclick: () => telaContar() }, "CONTINUAR"),
      deu ? null : h("button", { class: "grande", onclick: telaHistorico }, "Ver histórico"),
    ),
  );
  navigator.vibrate?.(deu ? 100 : [200, 100, 200]);
}
/* ---------------- histórico ---------------- */

function cartao(c, acoes = []) {
  return h("article", { class: `cartao ${c.status}` },
    h("div", { class: "linha" }, h("strong", {}, c.codigo), h("span", { class: "selo" }, c.status)),
    h("div", {}, c.produto_nome),
    h("div", { class: "selo" }, descrever(c)),
    h("div", { class: "linha numeros-linha" },
      h("span", {}, `Antes ${num(c.saldo_antes)}`),
      h("span", {}, `Depois ${num(!ehSoma(c) ? c.quantidade_contada
        : c.saldo_antes === null || c.saldo_antes === undefined ? null
        : Number(c.saldo_antes) + Number(c.quantidade_contada))}`),
      h("span", { class: c.diferenca === null || c.diferenca === undefined ? "" : corDif(c.diferenca) }, `Dif. ${sinal(c.diferenca)}`),
    ),
    h("small", {}, [hora(c.criado_em), c.funcionario_nome, c.deposito_nome].filter(Boolean).join(" · ")),
    c.erro ? h("p", { class: "erro" }, c.erro) : null,
    acoes,
  );
}

const podeReenviar = (c) =>
  diaDe(c.criado_em) === hoje() &&
  !(ehSoma(c) && (c.status === "pendente" || /PODE ter sido/.test(c.erro ?? ""))) &&
  (c.status === "erro" || (c.status === "pendente" && Date.now() - Date.parse(c.atualizado_em) > 3 * 60000));

async function reenviar(pedido, botao, aviso, depois) {
  if (/PODE ter sido/.test(aviso ?? "") && !confirm("Confira no Tiny antes. Reenviar mesmo assim?")) return;
  if (!confirm(`Enviar para o Tiny: ${pedido.codigo}, ${descrever(pedido)}?`)) return;
  botao.disabled = true;
  botao.textContent = "ENVIANDO…";
  try {
    let r = await chamar("lancar-balanco", pedido);
    if (r.duplicada) {
      const a = r.duplicada;
      if (confirm(`Já contado hoje às ${hora(a.criado_em)} por ${a.funcionario_nome}: ${num(a.quantidade_contada)}. Enviar mesmo assim?`)) {
        r = await chamar("lancar-balanco", { ...pedido, confirmaDuplicada: true });
      }
    }
    if (r.contagem) depois?.();
  } catch (e) {
    alert(e.message);
  }
  telaHistorico();
}

const tirarDaFila = (id) => guardar("fila", ler("fila", []).filter((f) => f.id !== id));

async function telaHistorico() {
  const lista = h("div", { class: "pilha" }, h("p", {}, "Carregando…"));
  const tela = mostrar(topo("Histórico de hoje", () => telaContar()), h("main", {}, lista));
  const deposito = estado.deposito;
  let contagens = [];
  let erro = null;
  try {
    contagens = (await chamar("dados", { acao: "historico", depositoId: deposito.id })).contagens;
  } catch (e) {
    erro = e.message;
  }
  if (tela !== telaAtual) return;

  const noServidor = new Set(contagens.filter((c) => c.status === "enviado").map((c) => c.id));
  noServidor.forEach(tirarDaFila);
  const idsServidor = new Set(contagens.map((c) => c.id));
  const locais = ler("fila", []).filter((f) => f.depositoId === deposito.id && !idsServidor.has(f.id));

  const cartoesLocais = locais.map((f) => {
    const meu = f.funcionarioId === estado.funcionario.id;
    const deHoje = diaDe(f.contadoEm) === hoje();
    const botao = h("button", { class: "grande principal", onclick: () => reenviar(f, botao, null, () => tirarDaFila(f.id)) }, "REENVIAR");
    return cartao(
      { ...f, status: "erro", quantidade_contada: f.quantidade, criado_em: f.contadoEm, saldo_antes: null, diferenca: null, erro: `Só neste celular. ${f.erro}` },
      [
        meu && deHoje ? botao : null,
        meu && !deHoje ? h("p", {}, "De outro dia: conte de novo.") : null,
        h("button", { class: "grande cancelar", onclick: () => confirm("Descartar esta contagem?") && (tirarDaFila(f.id), telaHistorico()) }, "DESCARTAR"),
      ],
    );
  });

  const cartoes = contagens.map((c) => {
    const botao = h("button", {
      class: "grande principal",
      onclick: () => reenviar({ id: c.id, codigo: c.codigo, quantidade_contada: c.quantidade_contada, operacao: c.operacao }, botao, c.erro, () => tirarDaFila(c.id)),
    }, "REENVIAR");
    return cartao(c, podeReenviar(c) ? [botao] : []);
  });

  lista.replaceChildren(
    ...(erro ? [h("p", { class: "erro" }, erro)] : []),
    ...cartoesLocais,
    ...cartoes,
    ...(!erro && !cartoes.length && !cartoesLocais.length ? [h("p", {}, "Nenhuma contagem hoje.")] : []),
  );
}

/* ---------------- admin ---------------- */

async function telaAdmin() {
  const area = h("main", {}, h("p", {}, "Carregando…"));
  const tela = mostrar(topo("Área admin", telaDeposito), area);
  let depositos, funcionarios;
  try {
    [{ depositos }, { funcionarios }] = await Promise.all([
      chamar("dados", { acao: "depositos" }),
      chamar("dados", { acao: "admin_funcionarios" }),
    ]);
    await baixarProdutos();
  } catch (e) {
    area.replaceChildren(h("p", { class: "erro" }, e.message));
    return;
  }
  if (tela !== telaAtual) return;

  const opcoes = (lista, todos) => [
    h("option", { value: "" }, todos),
    ...lista.map((x) => h("option", { value: x.id }, x.nome)),
  ];
  const de = h("input", { type: "date", value: hoje() });
  const ate = h("input", { type: "date", value: hoje() });
  const dep = h("select", {}, opcoes(depositos, "Todos"));
  const fun = h("select", {}, opcoes(funcionarios, "Todos"));
  const resultado = h("div", { class: "pilha" });
  let atuais = [];
  const exportar = h("button", {
    type: "button", class: "grande", disabled: true,
    onclick: () => {
      const url = URL.createObjectURL(new Blob([gerarCsv(atuais)], { type: "text/csv;charset=utf-8" }));
      h("a", { href: url, download: `contagens_${de.value}_a_${ate.value}.csv` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  }, "EXPORTAR CSV");

  async function filtrar() {
    exportar.disabled = true;
    resultado.replaceChildren(h("p", {}, "Buscando…"));
    try {
      atuais = (await chamar("dados", {
        acao: "admin_contagens", de: de.value, ate: ate.value, depositoId: dep.value, funcionarioId: fun.value,
      })).contagens;
      exportar.disabled = !atuais.length;
      resultado.replaceChildren(h("p", {}, `${num(atuais.length)} contagem(ns)`), ...atuais.map((c) => cartao(c)));
    } catch (e) {
      resultado.replaceChildren(h("p", { class: "erro" }, e.message));
    }
  }

  // Descobrir e gravar o ID de cada depósito no Tiny
  const sku = h("input", { autocapitalize: "characters", placeholder: "Código de qualquer produto" });
  const achados = h("div", { class: "pilha" });
  const mapa = h("p", {});
  const pintarMapa = () =>
    (mapa.textContent = depositos.map((d) => `${d.nome}: ${d.tiny_deposito_id ?? "não configurado"}`).join(" · "));
  pintarMapa();

  async function procurarDepositos() {
    const [p] = buscarProdutos(sku.value, estado.produtos).exatos;
    if (!p) return achados.replaceChildren(h("p", { class: "erro" }, "Código não encontrado."));
    achados.replaceChildren(h("p", {}, "Buscando no Tiny…"));
    try {
      const r = await chamar("dados", { acao: "admin_depositos_tiny", tinyId: p.tiny_id });
      achados.replaceChildren(
        ...r.depositos.map((t) =>
          h("div", { class: "cartao" },
            h("strong", {}, `${t.nome} (ID ${t.id})`),
            depositos.map((d) =>
              h("button", {
                class: "grande",
                onclick: async () => {
                  if (!confirm(`Ligar "${d.nome}" ao depósito "${t.nome}" (${t.id}) do Tiny?`)) return;
                  try {
                    depositos = (await chamar("dados", { acao: "admin_mapear_deposito", depositoId: d.id, tinyDepositoId: t.id })).depositos;
                    pintarMapa();
                  } catch (e) {
                    alert(e.message);
                  }
                },
              }, `Usar em ${d.nome}`),
            ),
          ),
        ),
      );
    } catch (e) {
      achados.replaceChildren(h("p", { class: "erro" }, e.message));
    }
  }

  const conectar = h("div", { class: "pilha" });
  conectar.append(
    h("button", {
      class: "grande",
      onclick: async () => {
        try {
          const { url } = await chamar("tiny-oauth", { acao: "url" });
          conectar.append(h("a", { class: "grande principal botao", href: url, target: "_blank", rel: "noopener" }, "ABRIR LOGIN DO TINY"));
        } catch (e) {
          alert(e.message);
        }
      },
    }, "Conectar ao Tiny"),
  );

  area.replaceChildren(
    h("form", { onsubmit: (e) => (e.preventDefault(), filtrar()) },
      h("div", { class: "campos" },
        h("label", {}, "De", de), h("label", {}, "Até", ate),
        h("label", {}, "Depósito", dep), h("label", {}, "Funcionário", fun),
      ),
      h("button", { class: "grande principal" }, "FILTRAR"),
    ),
    exportar,
    resultado,
    h("details", {},
      h("summary", {}, "Configuração do Tiny"),
      conectar,
      h("button", { class: "grande", onclick: async (e) => {
        e.target.disabled = true;
        await sincronizar();
        e.target.disabled = false;
        e.target.textContent = linhaProdutos.textContent;
      } }, "Atualizar produtos"),
      h("h3", {}, "IDs dos depósitos"),
      mapa, sku,
      h("button", { class: "grande", onclick: procurarDepositos }, "Buscar depósitos no Tiny"),
      achados,
    ),
  );
  filtrar();
}

/* ---------------- início ---------------- */

if (!SUPABASE_URL && !LOCAL) {
  mostrar(h("main", {}, h("h2", {}, "App não configurado"), h("p", {}, "Preencha SUPABASE_URL em config.js.")));
} else if (!estado.sessao) {
  telaLogin();
} else if (!estado.deposito) {
  telaDeposito();
} else {
  telaContar();
  carregarProdutos();
}
