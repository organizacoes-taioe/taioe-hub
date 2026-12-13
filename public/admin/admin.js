/* /admin/: os caminhos para as páginas internas da Taioé, as prévias e o que espera o Gere
   (pedido dele, 17/10/2026). O hub é público, então a lista não fica aqui: vem de
   conta.paginas_privadas (slug 'admin', em dados/paginas/admin.json do taioe-infra), que só o
   revisor geral lê; as outras contas recebem uma lista vazia. O banco aceita um só revisor geral
   (índice conta.papeis_um_revisor_geral), e a página mostra o email da conta que entrou. */
(function () {
  'use strict';
  var H = TaioeHub, sb = TaioeSessao.cliente();

  function el(tag, cls, texto) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (texto !== undefined && texto !== null && texto !== '') e.textContent = texto;
    return e;
  }
  // Só caminhos do próprio site ou https.
  function seguro(u) { return /^(\/(?!\/)|https:\/\/)/.test(u || '') ? u : ''; }

  function mostrarEspera(alvo, n) {
    alvo.textContent = n ? (n === 1 ? '1 espera você' : n + ' esperam você') : 'nada esperando';
    alvo.hidden = false;
    alvo.classList.toggle('espera', !!n);
  }

  // Quantos itens esperam o Gere numa das três páginas (pendências, comentários, notas), somando os
  // tipos dela. Mostra logo a última conta guardada neste aparelho e a corrige se algo mudou no
  // banco (TaioeFila.faltamEm; antes baixava tudo a cada visita, 12/12/2026).
  async function contarPendencias(alvo, pagina) {
    var tipos = TaioeFila.tiposDa(pagina), antes = 0, tem = true;
    tipos.forEach(function (t) { var g = TaioeFila.faltamGuardado(t.id); if (g === null) tem = false; else antes += g; });
    if (tem) mostrarEspera(alvo, antes);
    var n = 0;
    try { (await Promise.all(tipos.map(function (t) { return TaioeFila.faltamEm(sb, t.id); }))).forEach(function (x) { n += x; }); }
    catch (e) { return; }
    mostrarEspera(alvo, n);
  }

  // Os pedidos de livros feitos em /admin/sugestoes/ que o Claude ainda não viu.
  async function contarPedidos(alvo) {
    var r = await sb.schema('conta').from('respostas_privadas').select('item', { count: 'exact', head: true })
      .eq('pagina', 'sugestoes').eq('decisao', 'escolher').eq('lida', false);
    if (r.error || !r.count) return;
    alvo.textContent = r.count === 1 ? '1 pedido novo' : r.count + ' pedidos novos';
    alvo.hidden = false;
  }

  // Quantos livros estão na fila única de /admin/pedidos/ (ordem.js), sem os em andamento. Mostra
  // logo o último número visto neste aparelho e o atualiza.
  var CHAVE_FILA = 'hub:contagem:fila';
  function mostrarFila(alvo, n) { alvo.textContent = n === 1 ? '1 na fila' : n + ' na fila'; alvo.hidden = false; }
  async function contarFila(alvo) {
    var antes = null;
    try { antes = JSON.parse(localStorage.getItem(CHAVE_FILA) || 'null'); } catch (e) {}
    if (typeof antes === 'number') mostrarFila(alvo, antes);
    var n;
    try { var c = await TaioePedidos.carregar(sb); n = TaioePedidos.montar(c.dados, c.respostas).fila.length; }
    catch (e) { return; }
    try { localStorage.setItem(CHAVE_FILA, String(n)); } catch (e) {}
    mostrarFila(alvo, n);
  }

  function item(x) {
    var w = el('div', 'item'), href = seguro(x.href);
    var a = el(href ? 'a' : 'div', 'caminho');
    if (href) a.href = href;
    var nome = el('span', 'caminho-nome', x.titulo);
    if (x.previa) nome.appendChild(el('span', 'etiqueta', 'prévia'));
    if (TaioeFila.PAGINAS[x.contar]) {
      var c = el('span', 'etiqueta'); c.hidden = true; nome.appendChild(c);
      contarPendencias(c, x.contar);
    }
    if (x.contar === 'pedidos') {
      var f = el('span', 'etiqueta'); f.hidden = true; nome.appendChild(f);
      contarFila(f);
    }
    if (x.contar === 'sugestoes') {
      var s = el('span', 'etiqueta'); s.hidden = true; nome.appendChild(s);
      contarPedidos(s);
    }
    a.appendChild(nome);
    if (x.texto) a.appendChild(el('span', 'caminho-texto', x.texto));
    w.appendChild(a);
    var extras = (x.extras || []).filter(function (e) { return seguro(e.href); });
    if (extras.length) {
      var p = el('p', 'extras');
      extras.forEach(function (e) {
        var l = el('a', null, e.texto); l.href = seguro(e.href);
        p.appendChild(l);
      });
      w.appendChild(p);
    }
    return w;
  }

  function grupo(g) {
    var s = el('section', 'grupo');
    s.appendChild(el('h2', null, g.titulo));
    if (g.itens && g.itens.length) {
      var nav = el('nav', 'caminhos'); nav.setAttribute('aria-label', g.titulo);
      g.itens.forEach(function (x) { nav.appendChild(item(x)); });
      s.appendChild(nav);
    }
    if (g.lista && g.lista.length) {
      var ul = el('ul');
      g.lista.forEach(function (t) { ul.appendChild(el('li', null, t)); });
      s.appendChild(ul);
    }
    if (g.vazio) s.appendChild(el('p', 'vazio', g.vazio));
    return s;
  }

  async function carregar(sessao) {
    var r = await sb.schema('conta').from('paginas_privadas')
      .select('titulo, dados, atualizado_em').eq('slug', 'admin').maybeSingle();
    H.mostrar('carregando', false);
    if (r.error) { H.avisar('aviso', H.mensagemDeErro(r.error), 'erro'); return; }
    if (!r.data) { H.avisar('aviso', 'Esta página é só da administração da Taioé.', 'erro'); return; }
    var d = r.data.dados || {};
    document.title = r.data.titulo + ' · Taioé';
    H.$('titulo').textContent = r.data.titulo;
    H.$('intro').textContent = d.intro || '';
    H.$('email').textContent = sessao.user.email || '';
    H.$('atualizado').textContent = new Date(r.data.atualizado_em).toLocaleDateString('pt-BR');
    var raiz = H.$('grupos');
    (d.grupos || []).forEach(function (g) { raiz.appendChild(grupo(g)); });
    H.mostrar('conteudo', true);
  }

  (async function () {
    var sessao = await H.sessaoAtual();
    if (!sessao) { TaioeSessao.irParaEntrar(); return; }
    await carregar(sessao);
  })();
})();
