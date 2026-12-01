migrate(
  (app) => {
    // Backfill pontual: 6 vagas canceladas sem data_cancelamento registrada.
    // Seleção restrita por ID e por status/campo vazio: em qualquer outra cópia
    // do projeto nenhum desses IDs existe, então a migração não grava nada.
    const ids = [
      'hzi5xjqxft0thr3', // Supervisor Operacional Externo (Recife/PE)
      'q9pzfsm3dkz5910', // Agente de Apoio Limpeza (PCD) (Recife/PE)
      'xhwke227odf7cgk', // Carga e Descarga (BRF - Simões Filho/BA)
      'e0j0367obvs469n', // Carga e Descarga (BRF - Lauro de Freitas/BA)
      '4wp6m5wcf7w4396', // Carga e Descarga (BRF - Itapetinga/BA)
      'ijkq51dwzt871i2', // Carga e Descarga (BRF - Jaguarari/BA)
    ]

    for (const id of ids) {
      app
        .db()
        .newQuery(
          'UPDATE vacancies SET data_cancelamento = {:data} ' +
            "WHERE id = {:id} AND status_vaga = 'Cancelada' " +
            "AND (data_cancelamento IS NULL OR data_cancelamento = '')",
        )
        .bind({ data: '2026-11-30 00:00:00.000Z', id: id })
        .execute()
    }
  },
  (app) => {
    // Não reverte: a data foi informada pelo usuário e não há como distinguir
    // depois qual valor veio do backfill.
  },
)
