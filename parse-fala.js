// Interpretação da fala: "M L T cento e um, cinco mil..." -> { codigo: "MLT101", quantidade: 5359 }

const UNIDADES = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
  seis: 6, meia: 6, sete: 7, oito: 8, nove: 9,
};
const DEZ_A_DEZENOVE = {
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14,
  quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
};
const DEZENAS = {
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cincoenta: 50,
  sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
};
const CENTENAS = {
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300,
  quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500,
  seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900,
};
const PALAVRAS = { ...UNIDADES, ...DEZ_A_DEZENOVE, ...DEZENAS, ...CENTENAS };

// Nomes de letras que o reconhecedor às vezes escreve por extenso.
const LETRAS = {
  be: "b", ce: "c", de: "d", efe: "f", ge: "g", aga: "h", jota: "j", ka: "k", ca: "k",
  ele: "l", eme: "m", ene: "n", pe: "p", que: "q", erre: "r", esse: "s", te: "t",
  ve: "v", dabliu: "w", xis: "x", ipsilon: "y", ze: "z", se: "c",
};

// Anunciam que o próximo número é a quantidade.
const MARCA_QUANTIDADE = new Set(["tem", "quantidade", "sao"]);
const ZERAR = new Set(["zerar", "zera", "zere", "zerado", "zerada", "zerou"]);
const SOMAR = new Set([
  "add", "ad", "adicionar", "adiciona", "adicione", "adicionou", "somar", "soma", "some",
  "mais", "acrescentar", "acrescenta", "acrescente",
]);
const IGNORAR = new Set([
  "unidade", "unidades", "peca", "pecas", "codigo", "produto", "traco", "hifen",
  "achei", "achou", "aqui", "agora", "estoque", "palete", "pallet", "favor",
  "mm", "cm", "milimetro", "milimetros", "centimetro", "centimetros", "metro", "metros",
]);
// Não ajudam a identificar o produto pelo nome.
const VAZIAS = new Set(["de", "da", "do", "das", "dos", "o", "a", "e", "no", "na", "em", "numero", "n"]);
const tem = (obj, chave) => Object.prototype.hasOwnProperty.call(obj, chave);

export function normalizarTexto(texto) {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1") // 5.359 -> 5359
    .replace(/[-_/]/g, " ")
    .replace(/[,;:.!?]+/g, " | ");
}

export function normalizarCodigo(codigo) {
  return String(codigo ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Junta palavras de número (e dígitos) em itens: num, palavra, caixa, marca ou comando. */
function agrupar(tokens) {
  const itens = [];
  let n = null; // número em construção: { milhares, resto, digitos }
  let ligado = false; // houve um "e" depois do número em construção

  const fechar = () => {
    if (n) {
      const valor = n.milhares + n.resto;
      itens.push({ tipo: "num", valor, texto: n.digitos ?? String(valor) });
    }
    n = null;
    ligado = false;
  };

  // Em português: "cento E um", "vinte E cinco"; depois de "mil" o "e" é opcional.
  const cabe = (v) => {
    if (!n || n.fechado || v === 0) return false;
    if (n.resto === 0) return n.milhares > 0;
    if (!ligado) return false;
    const r = n.resto % 100;
    if (v >= 100) return false;
    if (v >= 10) return r === 0;
    return r === 0 || (r >= 20 && r % 10 === 0);
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if ((t === "um" || t === "uma") && /^pall?ete?$/.test(tokens[i + 1] ?? "")) continue;

    if (/^\d+$/.test(t)) {
      const v = Number(t);
      if (n && !n.fechado && n.milhares && n.resto === 0 && v > 0 && v < 1000 && t[0] !== "0") {
        n.resto = v; // "5 mil 359"
        n.digitos = null;
        n.fechado = true;
      } else {
        fechar();
        n = { milhares: 0, resto: v, digitos: t, fechado: false, literal: true };
      }
      ligado = false;
    } else if (t === "mil") {
      // "MLT 101 mil": 101 é do código e "mil" é a quantidade, não 101 mil.
      const doCodigo =
        n?.resto >= 100 &&
        itens.some((it) => it.tipo === "palavra" || it.tipo === "caixa") &&
        !itens.some((it) => it.tipo === "num" || it.tipo === "marca" || it.tipo === "comando");
      if (n && !doCodigo && n.milhares === 0 && n.resto > 0 && n.resto < 1000) {
        n = { milhares: n.resto * 1000, resto: 0, digitos: null, fechado: false };
      } else {
        fechar();
        n = { milhares: 1000, resto: 0, digitos: null, fechado: false };
      }
      ligado = false;
    } else if (tem(PALAVRAS, t)) {
      const v = PALAVRAS[t];
      if (!n?.literal && cabe(v)) {
        n.resto += v;
      } else {
        fechar();
        n = { milhares: 0, resto: v, digitos: null, fechado: v === 0 };
      }
      ligado = false;
    } else if (t === "e") {
      const prox = tokens[i + 1];
      if (n && (tem(PALAVRAS, prox) || /^\d+$/.test(prox ?? ""))) ligado = true;
      else {
        fechar();
        itens.push({ tipo: "palavra", texto: "e", falado: "e" }); // letra E
      }
    } else {
      fechar();
      if (t === "|" || IGNORAR.has(t)) continue;
      if (MARCA_QUANTIDADE.has(t)) itens.push({ tipo: "marca" });
      else if (ZERAR.has(t)) itens.push({ tipo: "comando", op: "zerar" });
      else if (SOMAR.has(t)) itens.push({ tipo: "comando", op: "somar" });
      else if (t === "caixa" || t === "caixas") itens.push({ tipo: "caixa", falado: t }); // só no nome
      else {
        const texto = tem(LETRAS, t) ? LETRAS[t] : t;
        itens.push({ tipo: "palavra", texto, falado: VAZIAS.has(t) ? t : texto }); // "efe" -> "f"
      }
    }
  }
  fechar();
  return itens;
}

/** "13 por 20", "13 x 20" ou uma medida que existe no cadastro viram uma coisa só: 13x20. */
function juntarMedidas(itens, medidas) {
  const saida = [];
  for (let i = 0; i < itens.length; i++) {
    const a = saida.at(-1);
    const it = itens[i];
    const base = a?.tipo === "num" || a?.tipo === "medida";
    if (base && ["x", "por", "vezes"].includes(it.texto) && itens[i + 1]?.tipo === "num") {
      saida[saida.length - 1] = { tipo: "medida", texto: `${a.texto}x${itens[++i].texto}` };
    } else if (base && it.tipo === "num" && medidas.has(`${a.texto}x${it.texto}`)) {
      saida[saida.length - 1] = { tipo: "medida", texto: `${a.texto}x${it.texto}` };
    } else saida.push(it);
  }
  return saida;
}

/**
 * { operacao: "zerar" | "somar" | null, codigo, termo, quantidade, soNumero }
 * operacao null = o número falado é o total (balanço).
 */
export function parseFala(texto, medidas = new Set()) {
  const tokens = normalizarTexto(texto).match(/[a-z]+|\d+|\|/g) ?? [];
  const itens = juntarMedidas(agrupar(tokens), medidas);
  const comandos = itens.filter((it) => it.tipo === "comando").map((it) => it.op);
  const operacao = comandos.includes("zerar") ? "zerar" : comandos.includes("somar") ? "somar" : null;
  const numeros = itens.map((it, i) => (it.tipo === "num" ? i : -1)).filter((i) => i >= 0);
  const ehNome = (it) => it.tipo === "palavra" || it.tipo === "caixa" || it.tipo === "medida";

  let iQtd = -1;
  let verboAntes = false; // "adicionar 300 na caixa correio 1"
  const ultimo = numeros.at(-1);
  if (operacao !== "zerar" && ultimo !== undefined) {
    const aposSomar = itens.findIndex((it, i) => it.tipo === "num" && itens[i - 1]?.op === "somar");
    if (aposSomar >= 0 && itens.slice(aposSomar + 1).some((it) => it.tipo === "palavra" || it.tipo === "medida")) {
      iQtd = aposSomar;
      verboAntes = true;
    } else {
      // Quantidade = último número. Com um número só, ele pertence ao produto,
      // a menos que venha depois de "tem"/"somar" ou não haja produto nenhum.
      const marcado = itens.slice(0, ultimo).some((it) => it.tipo === "marca" || it.op === "somar");
      const soComando = operacao === "somar" && !itens.slice(0, ultimo).some(ehNome);
      const depoisDaMedida = itens.slice(0, ultimo).some((it) => it.tipo === "medida");
      if (numeros.length >= 2 || marcado || soComando || depoisDaMedida) iQtd = ultimo;
    }
  }

  const doProduto = itens.filter(
    (it, i) => i !== iQtd && (iQtd < 0 || verboAntes || i < iQtd) && (it.tipo === "num" || ehNome(it)),
  );
  const codigo = normalizarCodigo(doProduto.filter((it) => it.tipo !== "caixa").map((it) => it.texto).join(""));
  const termo = doProduto
    .filter((it, i) => {
      if (!VAZIAS.has(it.falado)) return true;
      // "MLT E" / "MLT A": letra solta no fim do nome não é palavra vazia.
      return it.falado.length === 1 && i === doProduto.length - 1 && doProduto[i - 1]?.tipo === "palavra";
    })
    .map((it) => it.falado ?? it.texto);
  const soNumero =
    operacao === null && iQtd < 0 && doProduto.length === 1 && doProduto[0].tipo === "num" ? doProduto[0].valor : null;

  return { operacao, codigo, termo, quantidade: iQtd >= 0 ? itens[iQtd].valor : null, soNumero };
}
/** Distância de edição (com troca de vizinhos contando 1). */
function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

const prefixoComum = (a, b) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
};

const singular = (t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t);
// "biopack", "biopac" e "bio pak" soam igual.
const som = (t) => t.replace(/ck|k/g, "c").replace(/y/g, "i").replace(/([a-z])\1+/g, "$1");
const semZeros = (t) => (/^\d+$/.test(t) ? String(Number(t)) : /^\d/.test(t) ? t : som(singular(t)));
const tokensNome = (nome) =>
  (String(nome ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/(\d)\s*(?:mm|cm|m)(?![a-z0-9])/g, "$1 ") // 42mm x 300m -> 42 x 300
    .replace(/(\d)\s*x\s*(?=\d)/g, "$1x")
    .match(/\d+(?:x\d+)+|[a-z]+|\d+/g) ?? []).map(semZeros);

/** Medidas do cadastro, inclusive os começos ("16x11" de "16x11x6"). */
export function medidasDe(produtos) {
  const medidas = new Set();
  for (const p of produtos) {
    for (const t of tokensNome(p.nome).filter((x) => /^\d+x/.test(x))) {
      const partes = t.split("x");
      for (let n = 2; n <= partes.length; n++) medidas.add(partes.slice(0, n).join("x"));
    }
  }
  return medidas;
}

/** Junta pedaços que o reconhecedor separou: "m l t" -> "mlt", "bio pack" -> "biopac". */
function juntarPedacos(q, vocabulario) {
  const saida = [];
  for (let i = 0; i < q.length; i++) {
    let n = Math.min(4, q.length - i);
    while (n > 1 && !vocabulario.has(som(q.slice(i, i + n).join("")))) n--;
    saida.push(n > 1 ? som(q.slice(i, i + n).join("")) : q[i]);
    i += n - 1;
  }
  return saida;
}

const contem = (nome, t) =>
  nome.some(
    (n, i) =>
      n === t ||
      (/^[a-z]{4,}$/.test(t) && n.startsWith(t)) ||
      (/^\d+$/.test(t) && n.includes("x") && n.split("x").includes(t)) ||
      som(n + (nome[i + 1] ?? "")) === t, // "mltc"
  );

/** Produtos cujo nome contém tudo o que foi dito ("caixa correio 1"). */
function buscarPorNome(termo, produtos) {
  const nomes = produtos.map((p) => ({ p, nome: tokensNome(p.nome) }));
  const q = juntarPedacos(termo.map(semZeros), new Set(nomes.flatMap((x) => x.nome)));
  if (!q.some((t) => /^[a-z]{3,}/.test(t))) return [];
  const filtrar = (palavras) => nomes.filter(({ nome }) => palavras.every((t) => contem(nome, t)));
  let achados = filtrar(q);
  // "caixa biopack rosa": o cadastro não tem "caixa" no nome.
  if (!achados.length && q.includes("caixa")) {
    const semCaixa = q.filter((t) => t !== "caixa");
    if (semCaixa.length) achados = filtrar(semCaixa);
  }
  // "correio 1" junto no nome vale mais que um "1" solto em outro lugar.
  const [palavra, numero] = q.slice(-2);
  if (/^\d+$/.test(numero ?? "")) {
    const juntos = achados.filter(({ nome }) => nome.some((n, i) => n === palavra && nome[i + 1] === numero));
    if (juntos.length) achados = juntos;
  }
  return achados.sort((a, b) => a.nome.length - b.nome.length).map((x) => x.p);
}

/** { exatos, parecidos, achou } — por código e, se não achar, pelo nome. */
export function buscarProdutos(codigo, produtos, termo = []) {
  const alvos = [normalizarCodigo(codigo), normalizarCodigo(termo.join(""))].filter(Boolean);
  if (!alvos.length) return { exatos: [], parecidos: [], achou: false };
  for (const alvo of alvos) {
    const exatos = produtos.filter((p) => normalizarCodigo(p.codigo) === alvo || normalizarCodigo(p.apelido) === alvo);
    if (exatos.length) return { exatos, parecidos: [], achou: true };
  }
  const porNome = buscarPorNome(termo, produtos);
  if (porNome.length === 1) return { exatos: porNome, parecidos: [], achou: true };
  if (porNome.length) return { exatos: [], parecidos: porNome.slice(0, 6), achou: true };
  const alvo = alvos[0];
  const parecidos = produtos
    .map((p) => {
      const c = normalizarCodigo(p.codigo);
      return { p, d: distancia(alvo, c), pre: prefixoComum(alvo, c) };
    })
    .sort((a, b) => a.d - b.d || b.pre - a.pre || a.p.codigo.localeCompare(b.p.codigo))
    .slice(0, 3)
    .map((x) => x.p);
  return { exatos: [], parecidos, achou: false };
}

/** "correio 1", "mlt 101": depois dessa palavra um número é o modelo, não a quantidade. */
function familiaNumerada(palavra, produtos) {
  const p = semZeros(palavra);
  const sku = new RegExp(`^${normalizarCodigo(palavra)}\\d`);
  return produtos.some(
    (x) => sku.test(normalizarCodigo(x.codigo)) || tokensNome(x.nome).some((n, i, t) => n === p && /^\d+$/.test(t[i + 1])),
  );
}

/** Decide o próximo passo. `ativo` = último produto usado ("mais 300" sem dizer o nome). */
export function resolverPedido(lido, produtos, ativo = null) {
  const { codigo, termo, operacao, soNumero } = lido;
  let { quantidade } = lido;
  const conferir = (produto, qtd = quantidade) => ({ tipo: "conferir", produto, quantidade: qtd, operacao });
  if (ativo && !termo.length && (operacao || quantidade !== null)) return conferir(ativo);
  let busca = buscarProdutos(codigo, produtos, termo);
  if (ativo && soNumero !== null && !busca.exatos.length) return conferir(ativo, soNumero);
  if (!termo.length) return { tipo: "erro", mensagem: "Diga qual é o produto." };

  // "Biopack rosa 500": nada se chama assim, então o 500 é a quantidade.
  const ultimo = termo.at(-1);
  if (!busca.achou && quantidade === null && operacao !== "zerar" && termo.length > 1 && /^\d+$/.test(ultimo)) {
    const resto = termo.slice(0, -1);
    if (!familiaNumerada(resto.at(-1), produtos)) {
      const semNumero = buscarProdutos(resto.join(""), produtos, resto);
      if (semNumero.achou) {
        busca = semNumero;
        quantidade = Number(ultimo);
      }
    }
  }

  const { exatos, parecidos } = busca;
  if (exatos.length === 1) return conferir(exatos[0], quantidade);
  return { tipo: "escolher", opcoes: exatos.length ? exatos : parecidos, quantidade };
}
/**
 * Entre as alternativas do reconhecedor, prefere uma cujo produto exista,
 * sem nunca trocar a ação nem a quantidade ouvidas na primeira opção.
 */
export function escolherAlternativa(alternativas, produtos) {
  const medidas = medidasDe(produtos);
  const lidas = alternativas.map((texto) => ({ texto, ...parseFala(texto, medidas) }));
  const primeira = lidas[0];
  const melhor = lidas.find(
    (a) =>
      a.operacao === primeira.operacao &&
      (primeira.quantidade === null || a.quantidade === primeira.quantidade) &&
      buscarProdutos(a.codigo, produtos, a.termo).exatos.length,
  );
  return melhor ?? primeira;
}
