// Ao cancelar uma vaga sem data de cancelamento informada, grava a data do
// servidor no momento da gravação. Se a data já veio preenchida, preserva.
// Vale para qualquer caminho de gravação (app, importação, WordPress),
// pois todos passam pelos eventos de registro da coleção.
function fillDataCancelamentoIfCancelled(e) {
  var record = e.record
  if (
    record.getString('status_vaga') === 'Cancelada' &&
    record.getString('data_cancelamento') === ''
  ) {
    record.set('data_cancelamento', new Date().toISOString())
  }
  e.next()
}

onRecordCreate(fillDataCancelamentoIfCancelled, 'vacancies')
onRecordUpdate(fillDataCancelamentoIfCancelled, 'vacancies')
