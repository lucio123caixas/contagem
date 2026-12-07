// CSV no padrão do Excel brasileiro: ";" como separador, vírgula decimal e BOM.
const celula = (v) => {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita fórmula injetada
  return `"${s.replace(/"/g, '""')}"`;
};

const numero = (v) => (v === null || v === undefined ? null : Number(v));

export function gerarCsv(contagens) {
  const cabecalho = [
    "Data", "Hora", "Depósito", "Funcionário", "Código", "Produto", "Ação", "Antes",
    "Quantidade", "Diferença", "Status", "Lançamento Tiny", "Texto falado", "Erro",
  ];
  const linhas = contagens.map((c) => {
    const d = new Date(c.criado_em);
    const fuso = { timeZone: "America/Sao_Paulo" };
    return [
      d.toLocaleDateString("pt-BR", fuso),
      d.toLocaleTimeString("pt-BR", fuso),
      c.deposito_nome, c.funcionario_nome, c.codigo, c.produto_nome,
      c.operacao === "entrada" ? "somar" : Number(c.quantidade_contada) === 0 ? "zerar" : "total",
      numero(c.saldo_antes), numero(c.quantidade_contada), numero(c.diferenca),
      c.status, c.id_lancamento_tiny, c.texto_falado, c.erro,
    ];
  });
  return "﻿" + [cabecalho, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n");
}
