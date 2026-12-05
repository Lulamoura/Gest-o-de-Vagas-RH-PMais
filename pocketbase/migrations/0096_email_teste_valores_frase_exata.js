// Alinha o template de e-mail do Teste de Valores com a frase EXATA pedida pelo
// usuário (verbatim, sem acento em "ambito"): "escolha um valor pessoal que é
// MAIS essencial e um valor que é MENOS essencial para você no ambito
// profissional". A 0095 já tinha trocado a frase antiga pela forma com
// "âmbito" acentado; aqui só ajustamos o acento para bater letra a letra com o
// pedido. Idempotente: só regrava se a forma com "âmbito" estiver presente.
migrate(
  (app) => {
    let tpl
    try {
      tpl = app.findFirstRecordByFilter('email_templates', 'type = {:type}', {
        type: 'teste_valores',
      })
    } catch (_) {
      console.log('0096: template teste_valores não encontrado — nada a fazer')
      return
    }

    let body = tpl.getString('body')
    const fraseComAcento =
      'escolha um valor pessoal que é <strong>MAIS</strong> essencial e um valor que é <strong>MENOS</strong> essencial para você no âmbito profissional'
    const fraseExata =
      'escolha um valor pessoal que é <strong>MAIS</strong> essencial e um valor que é <strong>MENOS</strong> essencial para você no ambito profissional'

    if (body.indexOf(fraseComAcento) !== -1) {
      body = body.split(fraseComAcento).join(fraseExata)
      tpl.set('body', body)
      app.save(tpl)
      console.log('0096: acento de "ambito" ajustado para a frase exata do usuário')
    } else {
      console.log('0096: template já na forma exata — no-op')
    }
  },
  (app) => {
    // down: não restaura o acento — texto pedido pelo usuário
  },
)
