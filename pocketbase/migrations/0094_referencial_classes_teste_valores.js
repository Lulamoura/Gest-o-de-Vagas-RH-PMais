// 0094 — REFERENCIAL de classes/grupos por valor pessoal (Parte 2 do Teste de Valores).
// 100% aditivo: não altera tabulação, ranking, Top 5, tensões, itens, convites
// nem respostas. O rank continua 100% SALDO = MAIS − MENOS — a classe/grupo é
// apenas rótulo visual lido da matriz pelo lado RH (ficha do candidato).
//
// O que faz:
//   1) adiciona o campo `grupo` (text) em teste_valores_matriz;
//   2) grava classe A/B/C/D e grupo prioritário em CADA linha da matriz:
//        A — Convergência provável (verde):
//            Responsabilidade, Integridade, Respeito, Disciplina e constância,
//            Qualidade, Foco no cliente, Colaboração, Resultados sustentáveis,
//            Segurança e conformidade, Organização e planejamento
//        B — Compatível conforme função (azul): Adaptabilidade, Estabilidade
//        B — Compatível com atenção (azul): Inovação e experimentação
//            (grupo distinto dos demais B, exatamente como na tabela de referência)
//        C — Contextual (cinza):
//            Reconhecimento e visibilidade, Retorno financeiro
//        D — Tensão possível (amarelo):
//            Autonomia decisória, Competição individual, Harmonia nas relações,
//            Flexibilidade prática, Velocidade de resposta
//
// Idempotente: pode rodar de novo sem duplicar nem corromper nada.
migrate(
  (app) => {
    // --------------------------------------------------------- 1) campo grupo
    const col = app.findCollectionByNameOrId('teste_valores_matriz')
    if (!col.fields.getByName('classe')) {
      col.fields.add(
        new SelectField({ name: 'classe', values: ['A', 'B', 'C', 'D'], maxSelect: 1 }),
      )
    }
    if (!col.fields.getByName('grupo')) {
      col.fields.add(new TextField({ name: 'grupo', max: 120 }))
    }
    app.save(col)
    const REFERENCIAL = {
      'Convergência provável': [
        'Responsabilidade',
        'Integridade',
        'Respeito',
        'Disciplina e constância',
        'Qualidade',
        'Foco no cliente',
        'Colaboração',
        'Resultados sustentáveis',
        'Segurança e conformidade',
        'Organização e planejamento',
      ],
      'Compatível conforme função': ['Adaptabilidade', 'Estabilidade'],
      'Compatível com atenção': ['Inovação e experimentação'],
      Contextual: ['Reconhecimento e visibilidade', 'Retorno financeiro'],
      'Tensão possível': [
        'Autonomia decisória',
        'Competição individual',
        'Harmonia nas relações',
        'Flexibilidade prática',
        'Velocidade de resposta',
      ],
    }
    const GRUPO_POR_CLASSE = {
      'Convergência provável': 'A',
      'Compatível conforme função': 'B',
      'Compatível com atenção': 'B',
      Contextual: 'C',
      'Tensão possível': 'D',
    }

    let atualizadas = 0
    for (const grupo in REFERENCIAL) {
      for (const valor of REFERENCIAL[grupo]) {
        let rec
        try {
          rec = app.findFirstRecordByData('teste_valores_matriz', 'prioridade', valor)
        } catch (_) {
          continue
        }
        if (rec.getString('classe') === GRUPO_POR_CLASSE[grupo] && rec.getString('grupo') === grupo)
          continue
        rec.set('classe', GRUPO_POR_CLASSE[grupo])
        rec.set('grupo', grupo)
        app.save(rec)
        atualizadas++
      }
    }
    console.log('0094: linhas da matriz atualizadas = ' + atualizadas)
  },
  (app) => {
    // Sem reversão de conteúdo (o campo permanece, apenas vazio/válido).
  },
)
