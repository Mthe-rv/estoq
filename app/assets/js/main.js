import { renderApp } from "./router.js?v=estoq-app-cache-v10";
import { listenToAuthChanges } from "./auth.js?v=estoq-app-cache-v2";
import { applyTheme } from "./utils.js?v=estoq-app-cache-v2";

applyTheme();
listenToAuthChanges();

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const modal = document.querySelector(".payment-modal, .scanner-modal");
  if (!modal) return;
  window.dispatchEvent(new CustomEvent("estoq:close-modal"));
  modal.remove();
});

renderApp().catch((error) => {
  console.error("Erro ao iniciar o ESTOQ.", error);
  const app = document.getElementById("app");
  if (app) {
    app.innerHTML = `
      <section class="boot-fallback">
        <div class="boot-card">
          <img class="brand-logo brand-wordmark" src="./assets/img/estoq-logo-ai.png" alt="ESTOQ" />
          <h1>Não foi possível carregar</h1>
          <p>Atualize a página. Se continuar, tente novamente em alguns instantes.</p>
        </div>
      </section>
    `;
  }
});
