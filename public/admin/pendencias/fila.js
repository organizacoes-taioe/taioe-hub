/* As pendências do Gere (só o revisor geral): carregar e contar o que espera a resposta dele, por
   tipo. Usado por /admin/pendencias/, /admin/comentarios/ e /admin/notas/ (as filas) e por /admin/
   (o total em cada link). Cada tipo é uma página particular de revisão (biblia, biblia-comentarios,
   nao-ficcao, nao-ficcao-comentarios, traducoes, notas): o conteúdo vem de conta.paginas_privadas e
   as respostas de conta.respostas_privadas; resposta já aplicada pelo Claude (lida) sai da fila.
   Pedido do Gere, 24/10/2026: um link só, um tipo de cada vez, e no fim da fila o que ele já
   respondeu e o Claude ainda não aplicou. Os comentários dos usuários dos Cards estiveram aqui de
   24/10 a 04/11/2026; desde então ele os resolve pedindo direto ao Claude, na conversa. */
(function () {
  'use strict';

  // Três páginas (pedido do Gere, 04/11/2026): as pendências; os comentários dos Padres e dos
  // autores, que são muitos e de trabalho mais lento; e as notas gerais da Biblioteca, em lotes.
  var PAGINAS = {
    pendencias: { href: '/admin/pendencias/', titulo: 'Pendências' },
    comentarios: { href: '/admin/comentarios/', titulo: 'Comentários' },
    notas: { href: '/admin/notas/', titulo: 'Notas' }
  };
  var TIPOS = [
    { id: 'biblia', rotulo: 'Bíblia: tradução', pagina: 'pendencias' },
    { id: 'nao-ficcao', rotulo: 'Não-ficção: tradução', pagina: 'pendencias' },
    // As decisões mais delicadas das traduções nossas da Biblioteca (pedido do Gere, 26/10/2026).
    { id: 'traducoes', rotulo: 'Biblioteca: traduções', pagina: 'pendencias' },
    { id: 'biblia-comentarios', rotulo: 'Bíblia: comentários dos Padres', pagina: 'comentarios' },
    { id: 'nao-ficcao-comentarios', rotulo: 'Não-ficção: comentários', pagina: 'comentarios' },
    // As notas de contexto dos livros em português da Biblioteca, em lotes (pedido do Gere, 04/11/2026).
    { id: 'notas', rotulo: 'Biblioteca: notas', pagina: 'notas' }
  ];
  function tiposDa(pagina) { return TIPOS.filter(function (t) { return t.pagina === pagina; }); }
  function paginaDe(tipo) { var t = TIPOS.filter(function (x) { return x.id === tipo; })[0]; return t ? t.pagina : ''; }

  // As respostas de uma página, em lotes de 1000 (o máximo que a API devolve de uma vez), todos
  // juntos depois de saber quantas são (eram um depois do outro: 12 idas e voltas nos comentários
  // dos Padres, 12/12/2026).
  var LOTE = 1000;
  async function respostasDe(sb, pagina) {
    var respostas = {};
    function tabela() { return sb.schema('conta').from('respostas_privadas'); }
    var n = await tabela().select('item', { count: 'exact', head: true }).eq('pagina', pagina);
    if (n.error) throw n.error;
    var lotes = [];
    // Um lote a mais, caso alguma resposta entre entre a contagem e a leitura.
    for (var de = 0; de <= (n.count || 0); de += LOTE) {
      lotes.push(tabela().select('item, decisao, texto, explicacao, atualizado_em, lida')
        .eq('pagina', pagina).order('item').range(de, de + LOTE - 1));
    }
    (await Promise.all(lotes)).forEach(function (r) {
      if (r.error) throw r.error;
      (r.data || []).forEach(function (x) { respostas[x.item] = x; });
    });
    return respostas;
  }

  /* O conteúdo de cada página fica guardado neste aparelho (IndexedDB «hub:paginas») e só se baixa
     de novo quando muda no banco (atualizado_em). Os comentários dos Padres passam de 11 MB e eram
     baixados inteiros a cada visita (12/12/2026). Sem IndexedDB, baixa sempre, como antes. «Sair e
     apagar os dados deste aparelho» apaga a base junto com as outras do prefixo hub:. */
  function base() {
    return new Promise(function (ok) {
      try {
        var req = indexedDB.open('hub:paginas', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('paginas'); };
        req.onsuccess = function () { ok(req.result); };
        req.onerror = req.onblocked = function () { ok(null); };
      } catch (e) { ok(null); }
    });
  }
  async function guardada(tipo) {
    var db = await base();
    if (!db) return null;
    return new Promise(function (ok) {
      try {
        var req = db.transaction('paginas').objectStore('paginas').get(tipo);
        req.onsuccess = function () { ok(req.result || null); };
        req.onerror = function () { ok(null); };
      } catch (e) { ok(null); }
    });
  }
  async function guardar(tipo, valor) {
    var db = await base();
    if (!db) return;
    try { db.transaction('paginas', 'readwrite').objectStore('paginas').put(valor, tipo); } catch (e) {}
  }

  async function conteudoDe(sb, tipo) {
    var tabela = sb.schema('conta').from('paginas_privadas');
    var v = await tabela.select('atualizado_em').eq('slug', tipo).maybeSingle();
    if (v.error) throw v.error;
    if (!v.data) return { capitulos: [] };
    var g = await guardada(tipo);
    if (g && g.atualizado_em === v.data.atualizado_em && g.dados) return g.dados;
    var r = await sb.schema('conta').from('paginas_privadas').select('dados, atualizado_em').eq('slug', tipo).maybeSingle();
    if (r.error) throw r.error;
    var dados = (r.data && r.data.dados) || { capitulos: [] };
    if (r.data) guardar(tipo, { atualizado_em: r.data.atualizado_em, dados: dados });
    return dados;
  }

  async function carregarPagina(sb, tipo) {
    var feito = await Promise.all([conteudoDe(sb, tipo), respostasDe(sb, tipo)]);
    return { tipo: tipo, dados: feito[0], respostas: feito[1] };
  }

  function carregar(sb, tipo) { return carregarPagina(sb, tipo); }

  // Os itens que pedem resposta numa página (os casos de um estudo são só leitura).
  function itensDaPagina(dados) {
    var ids = [];
    ((dados || {}).capitulos || []).forEach(function (c) {
      (c.secoes || []).forEach(function (s) {
        (s.itens || []).forEach(function (i) { if (i.tipo !== 'casos') ids.push(i.id); });
      });
    });
    return ids;
  }

  // { faltam: sem resposta, respondidas: respondidas e ainda não aplicadas }
  function contar(c) {
    if (!c) return null;
    var n = { faltam: 0, respondidas: 0 };
    itensDaPagina(c.dados).forEach(function (id) {
      var r = c.respostas[id];
      if (!r) n.faltam++;
      else if (!r.lida) n.respondidas++;
    });
    return n;
  }

  window.TaioeFila = { TIPOS: TIPOS, PAGINAS: PAGINAS, tiposDa: tiposDa, paginaDe: paginaDe, carregar: carregar, contar: contar };
})();
