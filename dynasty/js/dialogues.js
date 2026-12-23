// dialogues.js — AQUI você escreve as conversas dos NPCs (não precisa mexer em mais nada)
//
// COMO FUNCIONA
//   Uma conversa é um conjunto de "nós". Cada nó tem um texto (o que o NPC diz) e uma lista de
//   escolhas (o que o jogador pode responder). Cada escolha aponta para o próximo nó.
//
//   nome_do_no: {
//     text: 'Olá, {nome}!',                  // texto fixo OU função: (ctx) => 'texto'
//     choices: [
//       { text: 'Fale da cidade.', next: 'cidade' },            // vai para o nó "cidade"
//       { text: 'Conte mais.', next: 'mais', if: ({ flags }) => flags.contou },   // só aparece se a condição for verdadeira
//       { text: 'Aceito!', do: ({ flags }) => { flags.aceitou = true; }, next: 'obrigado' },   // executa uma ação
//       { text: 'Adeus.', end: true },                           // encerra a conversa
//     ],
//   }
//
//   Dentro dos textos você pode usar {nome}, {oficio} e {cidade}.
//   O "ctx" das funções tem: npc, city (cidade do NPC), flags (memória deste NPC), state (o jogo todo).
//
// QUAL CONVERSA CADA NPC USA (nesta ordem)
//   1. npc.data.dialogue.tree          (definida por código, para um NPC específico)
//   2. DIALOGUES.byName['Nome Sobrenome']
//   3. DIALOGUES.byRole[ofício]        (morador, artesão, pescador, lavrador, mercador)
//   4. DIALOGUES.default

const round10 = n => Math.round(n / 10) * 10;
// Cidades vizinhas ordenadas por distância: [{ c: cidade, d: distância }]
export const vizinhas = ({ npc, state }) => state.cityList
  .filter(c => c !== npc.city)
  .map(c => ({ c, d: round10(Math.hypot(c.x - npc.city.x, c.z - npc.city.z)) }))
  .sort((a, b) => a.d - b.d);

// Nós que todos compartilham (cada ofício pode sobrescrever qualquer um)
const BASE = {
  oi: {
    text: 'Bom dia, viajante! Eu sou {nome}, {oficio} de {cidade}.',
    choices: [
      { text: 'Fale-me desta cidade.', next: 'cidade' },
      { text: 'Que outras cidades existem por aqui?', next: 'vizinhas' },
      { text: 'E as estradas? São seguras?', next: 'estradas' },
      { text: 'Conte mais sobre você.', next: 'sobre', if: ({ flags }) => !flags.contou },
      { text: 'Você falou que gosta do seu ofício... conte mais.', next: 'mais', if: ({ flags }) => flags.contou },
      { text: 'Adeus.', end: true },
    ],
  },
  cidade: {
    text: ({ city }) => `{cidade} é ${{ river: 'uma cidade à beira do rio, com ponte e cais', near: 'uma vila perto do rio', far: 'uma vila do interior, com um poço na praça' }[city.kind]}. `
      + `Temos ${city.houseCount} casas.`,
    choices: [
      { text: 'Entendi.', next: 'oi' },
      { text: 'Não entendi.', next: 'duvida' },
    ],
  },
  duvida: {
    text: 'Você é bem burro, não?!', next: 'oi',
  },
  vizinhas: {
    text: ctx => 'Daqui, as mais próximas são: ' + vizinhas(ctx).slice(0, 3).map(v => `${v.c.name} (a uns ${v.d} passos)`).join(', ') + '.',
    choices: [{ text: 'Obrigado.', next: 'oi' }],
  },
  estradas: {
    text: ({ state }) => `Todas as cidades se ligam por estradas. Há bifurcações com placas, e ${state.roadNet ? state.roadNet.innList.length : 0} estalagens no caminho. Quem anda de dia sofre menos.`,
    choices: [{ text: 'Vou tomar cuidado.', next: 'oi' }],
  },
  sobre: {
    text: 'Trabalho aqui desde sempre. Não é fácil, mas é o meu lugar.',
    choices: [{ text: 'Respeito isso.', do: ({ flags }) => { flags.contou = true; }, next: 'oi' }],
  },
  mais: {
    text: 'Quem diria que alguém se interessaria... Volte sempre, viajante.',
    choices: [{ text: 'Voltarei.', end: true }],
  },
};

export const DIALOGUES = {
  default: { start: 'oi', nodes: BASE },

  byRole: {
    pescador: {
      start: 'oi',
      nodes: { ...BASE, oi: { ...BASE.oi, text: 'Ah, um forasteiro! Eu sou {nome}, e o rio é a minha vida. Pesco aqui em {cidade} há anos.' } },
    },
    mercador: {
      start: 'oi',
      nodes: {
        ...BASE,
        oi: { ...BASE.oi, text: 'Sou {nome}, mercador. Já cruzei todas estas estradas!', choices: [
          { text: 'Quais estalagens existem?', next: 'estradas' }, ...BASE.oi.choices] },
      },
    },
  },

  byName: {
    // 'Pia Moleiro': { start: 'oi', nodes: { oi: { text: 'Só falo com quem traz pão fresco.', choices: [{ text: 'Adeus.', end: true }] } } },
  },
};

export function pickDialogue(npc) {
  return npc.data.dialogue.tree || DIALOGUES.byName[npc.name] || DIALOGUES.byRole[npc.role] || DIALOGUES.default;
}
