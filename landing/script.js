const menuButton = document.querySelector("[data-menu-toggle]");
const nav = document.querySelector("[data-site-nav]");

function normalizeBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

const appUrl = normalizeBaseUrl(window.ESTOQ_CONFIG?.APP_URL) || `${window.location.origin}/app`;

document.querySelectorAll("[data-app-route]").forEach((link) => {
  const route = String(link.dataset.appRoute || "").replace(/^#?\/?/, "");
  link.href = `${appUrl}/#/${route}`;
});

function closeMenu() {
  nav?.classList.remove("open");
  document.body.classList.remove("menu-open");
  menuButton?.setAttribute("aria-expanded", "false");
}

function toggleMenu() {
  const isOpen = nav?.classList.toggle("open");
  document.body.classList.toggle("menu-open", Boolean(isOpen));
  menuButton?.setAttribute("aria-expanded", String(Boolean(isOpen)));
}

menuButton?.setAttribute("aria-expanded", "false");
menuButton?.addEventListener("click", toggleMenu);

document.querySelectorAll("[data-site-nav] a").forEach((link) => {
  link.addEventListener("click", closeMenu);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMenu();
});

document.addEventListener("click", (event) => {
  if (!nav?.classList.contains("open")) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (nav.contains(target) || menuButton?.contains(target)) return;
  closeMenu();
});

document.querySelectorAll(".faq-list details").forEach((item) => {
  item.addEventListener("toggle", () => {
    if (!item.open) return;
    document.querySelectorAll(".faq-list details").forEach((other) => {
      if (other !== item) other.removeAttribute("open");
    });
  });
});

const screens = [
  {
    label: "Dashboard",
    kicker: "Visão geral",
    description: "Resumo do dia, caixa, estoque baixo e ações rápidas para decidir melhor.",
    src: "./assets/screens/dashboard.png",
    alt: "Tela de início do ESTOQ com resumo de vendas, estoque baixo, caixa e ações rápidas.",
  },
  {
    label: "Produtos",
    kicker: "Catálogo",
    description: "Cadastro, preços, margem, validade, código de barras e catálogo completo.",
    src: "./assets/screens/produtos.png",
    alt: "Tela de produtos do ESTOQ com cadastro e catálogo de itens.",
  },
  {
    label: "Vendas",
    kicker: "Venda rápida",
    description: "Carrinho, pagamento, cliente, vendedor e histórico de vendas em uma tela só.",
    src: "./assets/screens/vendas.png",
    alt: "Tela de vendas do ESTOQ com venda rápida e histórico.",
  },
  {
    label: "Estoque",
    kicker: "Movimentação",
    description: "Entrada, saída, validade, alerta de reposição e consulta por produto.",
    src: "./assets/screens/estoque.png",
    alt: "Tela de estoque do ESTOQ com movimentação, validade e consulta por produto.",
  },
  {
    label: "Caixa",
    kicker: "Financeiro",
    description: "Entradas, saídas, saldo do dia, contas a receber e fechamento de caixa.",
    src: "./assets/screens/caixa.png",
    alt: "Tela de caixa do ESTOQ com entradas, saídas, saldo e contas a receber.",
  },
  {
    label: "Clientes",
    kicker: "Relacionamento",
    description: "Cadastro completo, contato, endereço, documento e histórico do cliente.",
    src: "./assets/screens/clientes.png",
    alt: "Tela de clientes do ESTOQ com cadastro e consulta.",
  },
  {
    label: "Relatórios",
    kicker: "Gestão",
    description: "Indicadores de vendas, recebimentos, lucro, ticket médio e estoque baixo.",
    src: "./assets/screens/relatorios.png",
    alt: "Tela de relatórios do ESTOQ com indicadores de vendas, recebimentos e estoque.",
  },
];

const carousel = document.querySelector("[data-screen-carousel]");
if (carousel) {
  const tabs = Array.from(carousel.querySelectorAll("[data-screen-tab]"));
  const image = carousel.querySelector("[data-screen-image]");
  const title = carousel.querySelector("[data-screen-title]");
  const kicker = carousel.querySelector("[data-screen-kicker]");
  const description = carousel.querySelector("[data-screen-description]");
  const current = carousel.querySelector("[data-screen-current]");
  const previous = carousel.querySelector("[data-screen-prev]");
  const next = carousel.querySelector("[data-screen-next]");
  let activeIndex = 0;

  function setScreen(index) {
    activeIndex = (index + screens.length) % screens.length;
    const screen = screens[activeIndex];

    tabs.forEach((tab, tabIndex) => {
      const isActive = tabIndex === activeIndex;
      tab.classList.toggle("active", isActive);
      tab.setAttribute("aria-selected", String(isActive));
    });

    if (title) title.textContent = screen.label;
    if (kicker) kicker.textContent = screen.kicker;
    if (description) description.textContent = screen.description;
    if (current) current.textContent = String(activeIndex + 1);
    if (!image) return;

    image.classList.add("is-changing");
    window.setTimeout(() => {
      image.src = screen.src;
      image.alt = screen.alt;
      image.classList.remove("is-changing");
    }, 120);
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => setScreen(Number(tab.dataset.screenTab || 0)));
  });

  previous?.addEventListener("click", () => setScreen(activeIndex - 1));
  next?.addEventListener("click", () => setScreen(activeIndex + 1));
}

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      });
    },
    { rootMargin: "0px 0px -10% 0px", threshold: 0.08 }
  );

  document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
} else {
  document.querySelectorAll(".reveal").forEach((element) => element.classList.add("visible"));
}
