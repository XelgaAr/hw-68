import { runScenario } from './scenario.mjs'

const button = document.querySelector('#run')
const status = document.querySelector('#run-status')
button.addEventListener('click', async () => {
  button.disabled = true
  status.textContent = 'Отправляем запросы…'
  for (const row of document.querySelectorAll('details')) {
    row.querySelector('code').textContent = 'Ожидание'
    for (const pre of row.querySelectorAll('pre')) pre.textContent = ''
  }
  try {
    await runScenario(fetch, (step, number) => {
      const row = document.getElementById(step.name)
      const [request, response] = row.querySelectorAll('pre')
      row.querySelector('code').textContent = step.method + ' · ' + step.status
      request.textContent = step.method + ' ' + step.path + (step.body ? '\n' + JSON.stringify(step.body, null, 2) : '')
      response.textContent = JSON.stringify(step.result, null, 2)
      status.textContent = 'Выполнено ' + number + ' из 8'
    })
    status.textContent = 'Выполнено 8 из 8 · временные статьи удалены'
  } catch (error) {
    status.textContent = error.message
  } finally { button.disabled = false }
})
