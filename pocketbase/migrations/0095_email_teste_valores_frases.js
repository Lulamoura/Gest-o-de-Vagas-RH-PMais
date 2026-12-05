// Ajustes finos no e-mail do convite do Teste de Valores (100% aditivo):
// 1) troca a frase "escolha a alternativa que MAIS se parece..." pela frase
//    "escolha um valor pessoal que é MAIS essencial e um valor que é MENOS
//    essencial para você no âmbito profissional";
// 2) o texto de validade agora usa {{validade_label}}, que o hook
//    teste_valores_send_invite preenche com a DATA E HORA reais do expires_at
//    do convite (campo validade), formatadas em pt-BR.
// Idempotente: só atualiza o template type=teste_valores se ele ainda tiver a
// frase antiga (regravar é no-op nas cópias onde já rodou).
migrate(
  (app) => {
    let tpl
    try {
      tpl = app.findFirstRecordByFilter('email_templates', 'type = {:type}', {
        type: 'teste_valores',
      })
    } catch (_) {
      console.log('0095: template teste_valores não encontrado — nada a fazer')
      return
    }

    let body = tpl.getString('body')
    const fraseAntiga =
      'em cada um dos 20 blocos, escolha a alternativa que <strong>MAIS</strong> se parece com você e a que <strong>MENOS</strong> se parece, sempre de forma espontânea.'
    const fraseNova =
      'em cada um dos 20 blocos, escolha um valor pessoal que é <strong>MAIS</strong> essencial e um valor que é <strong>MENOS</strong> essencial para você no âmbito profissional, sempre de forma espontânea.'

    let alterou = false
    if (body.indexOf(fraseAntiga) !== -1) {
      body = body.split(fraseAntiga).join(fraseNova)
      alterou = true
    }

    // Garante o placeholder {{validade_label}} no trecho de validade
    if (body.indexOf('{{validade_label}}') === -1 && body.indexOf('Validade do link') !== -1) {
      const linhas = body.split('</p>')
      for (let i = 0; i < linhas.length; i++) {
        if (linhas[i].indexOf('Validade do link') !== -1) {
          linhas[i] = '<p><strong>Validade do link:</strong> {{validade_label}}'
          alterou = true
          break
        }
      }
      body = linhas.join('</p>')
    }

    if (alterou) {
      tpl.set('body', body)
      app.save(tpl)
      console.log('0095: template teste_valores atualizado (frase + validade_label)')
    } else {
      console.log('0095: template teste_valores já atualizado — no-op')
    }
  },
  (app) => {
    // down: não restaura a frase antiga — ajuste de texto solicitado pelo usuário
  },
)
