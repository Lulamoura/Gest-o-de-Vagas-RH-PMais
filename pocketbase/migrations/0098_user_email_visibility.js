/// <reference path="../pb_data/types.d.ts" />

// Liga a visibilidade do e-mail (emailVisibility) do usuário
// recrutamento@pmaisservicos.com.br (Pamela Lima), para que o e-mail
// apareça nas listagens da Gestão de Usuários. Idempotente: não altera
// nenhum outro campo e é no-op se o registro não existir.
migrate(
  (app) => {
    const targetEmail = 'recrutamento@pmaisservicos.com.br'
    let records = []
    try {
      records = app.findRecordsByFilter('users', 'email = {:email}', '', 0, 0, {
        email: targetEmail,
      })
    } catch (_) {
      records = []
    }
    for (const user of records) {
      if (!user.getBool('emailVisibility')) {
        user.set('emailVisibility', true)
        app.save(user)
      }
    }
  },
  (app) => {
    const targetEmail = 'recrutamento@pmaisservicos.com.br'
    let records = []
    try {
      records = app.findRecordsByFilter('users', 'email = {:email}', '', 0, 0, {
        email: targetEmail,
      })
    } catch (_) {
      records = []
    }
    for (const user of records) {
      if (user.getBool('emailVisibility')) {
        user.set('emailVisibility', false)
        app.save(user)
      }
    }
  },
)
