export function renderCheckoutSuccess() {
  return `
    <section class="billing-result-page">
      <article class="panel billing-result success">
        <span class="eyebrow">Pagamento recebido</span>
        <h2>Estamos ativando sua assinatura</h2>
        <p>A Wiven confirmou o pagamento. A ativacao do plano acontece automaticamente pelo webhook.</p>
        <div class="form-actions">
          <button class="button primary" type="button" data-route="/dashboard">Ir para o inicio</button>
          <button class="button soft" type="button" data-route="/subscription">Ver assinatura</button>
        </div>
      </article>
    </section>
  `;
}

export function renderCheckoutCanceled() {
  return `
    <section class="billing-result-page">
      <article class="panel billing-result canceled">
        <span class="eyebrow">Pagamento cancelado</span>
        <h2>Nenhuma cobranca foi feita</h2>
        <p>Voce voltou antes de finalizar a assinatura. O plano da empresa continua como estava.</p>
        <div class="form-actions">
          <button class="button primary" type="button" data-route="/subscription">Voltar aos planos</button>
          <button class="button soft" type="button" data-route="/dashboard">Ir para o inicio</button>
        </div>
      </article>
    </section>
  `;
}
