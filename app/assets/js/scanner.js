import { icon } from "./icons.js";
import { toast } from "./utils.js";

const HTML5_QRCODE_LOCAL_SRC = "./assets/vendor/html5-qrcode.min.js";

let libraryPromise = null;
let activeScanner = null;

function isSecureCameraContext() {
  return window.isSecureContext || ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
}

function normalizeCode(value) {
  return String(value || "").trim();
}

function scannerFormats() {
  const formats = window.Html5QrcodeSupportedFormats;
  if (!formats) return undefined;

  return [
    formats.QR_CODE,
    formats.CODE_128,
    formats.CODE_39,
    formats.CODE_93,
    formats.CODABAR,
    formats.EAN_13,
    formats.EAN_8,
    formats.ITF,
    formats.UPC_A,
    formats.UPC_E,
    formats.DATA_MATRIX,
    formats.PDF_417,
    formats.AZTEC,
  ].filter((format) => format !== undefined && format !== null);
}

function cameraErrorMessage(error) {
  const message = `${error?.name || ""} ${error?.message || error || ""}`.toLowerCase();

  if (!isSecureCameraContext()) {
    return "A câmera só funciona em conexão segura HTTPS.";
  }

  if (message.includes("notallowed") || message.includes("permission") || message.includes("denied")) {
    return "Permissão da câmera bloqueada. Ative a câmera nas configurações do navegador.";
  }

  if (message.includes("notfound") || message.includes("device") || message.includes("camera") || message.includes("found")) {
    return "Nenhuma câmera foi encontrada neste dispositivo.";
  }

  return "Não foi possível iniciar o leitor. Tente novamente.";
}

function loadHtml5Qrcode() {
  if (window.Html5Qrcode) return Promise.resolve();
  if (libraryPromise) return libraryPromise;

  const loadScript = (src) =>
    new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error("Falha ao carregar leitor.")), { once: true });
        return;
      }

      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Falha ao carregar leitor."));
      document.head.appendChild(script);
    });

  libraryPromise = loadScript(HTML5_QRCODE_LOCAL_SRC);
  return libraryPromise;
}

function nativeFormats() {
  return [
    "qr_code",
    "code_128",
    "code_39",
    "code_93",
    "codabar",
    "data_matrix",
    "ean_13",
    "ean_8",
    "itf",
    "pdf417",
    "upc_a",
    "upc_e",
    "aztec",
  ];
}

async function createNativeBarcodeDetector() {
  if (!("BarcodeDetector" in window)) return null;

  try {
    const supported = await window.BarcodeDetector.getSupportedFormats?.();
    const formats = supported?.length ? nativeFormats().filter((format) => supported.includes(format)) : nativeFormats();
    return new window.BarcodeDetector({ formats });
  } catch {
    return new window.BarcodeDetector();
  }
}

async function getCameraStream() {
  const baseVideo = {
    facingMode: { ideal: "environment" },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  };

  try {
    return await navigator.mediaDevices.getUserMedia({ video: baseVideo, audio: false });
  } catch (error) {
    const cameras = await navigator.mediaDevices.enumerateDevices?.();
    const videoCameras = (cameras || []).filter((device) => device.kind === "videoinput");
    const backCamera =
      videoCameras.find((device) => /back|rear|environment|traseira|trasera|camera 2|câmera 2/i.test(device.label || "")) ||
      videoCameras[videoCameras.length - 1];

    if (!backCamera?.deviceId) throw error;
    return navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: { exact: backCamera.deviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  }
}

function clearScriptIfFailed(src) {
  const existing = document.querySelector(`script[src="${src}"]`);
  if (!existing || window.Html5Qrcode) return;
  existing.remove();
}

function resetLibraryPromiseOnFailure() {
  clearScriptIfFailed(HTML5_QRCODE_LOCAL_SRC);
  libraryPromise = null;
}

function defaultOptions(options = {}) {
  return {
    title: "Escanear Produto",
    eyebrow: "Leitor inteligente",
    message: "Aponte a câmera traseira para o QR Code ou código de barras.",
    manualPlaceholder: "Código manual",
    submitLabel: "Buscar produto",
    ...options,
  };
}

function pickBackCamera(cameras = []) {
  if (!cameras.length) return null;

  const backCamera = cameras.find((camera) => /back|rear|environment|traseira|trasera|camera 2|câmera 2/i.test(camera.label || ""));
  return backCamera || cameras[cameras.length - 1] || cameras[0];
}

function qrcodeRegion(viewfinderWidth, viewfinderHeight) {
  const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
  const size = Math.floor(minEdge * 0.72);
  return { width: size, height: size };
}

export class BarcodeScannerModal {
  constructor({ open = false, onClose = () => {}, onScanSuccess = () => {}, onScanError = () => {}, ...options } = {}) {
    this.config = defaultOptions(options);
    this.onClose = onClose;
    this.onScanSuccess = onScanSuccess;
    this.onScanError = onScanError;
    this.readerId = `html5-qrcode-reader-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.modal = null;
    this.reader = null;
    this.started = false;
    this.stopping = false;
    this.scanned = false;
    this.nativeStream = null;
    this.nativeFrame = null;
    this.nativeVideo = null;
    this.listeners = [];

    if (open) this.open();
  }

  open() {
    if (activeScanner && activeScanner !== this) activeScanner.close({ notify: false });
    activeScanner = this;
    this.scanned = false;
    this.render();
    requestAnimationFrame(() => this.start());
  }

  render() {
    this.listeners.forEach((remove) => remove());
    this.listeners = [];
    this.modal?.remove();
    this.modal = null;

    this.modal = document.createElement("div");
    this.modal.className = "scanner-modal";
    this.modal.setAttribute("role", "dialog");
    this.modal.setAttribute("aria-modal", "true");
    this.modal.innerHTML = `
      <div class="scanner-panel">
        <div class="scanner-head">
          <div>
            <span class="eyebrow">${this.config.eyebrow}</span>
            <h2>${this.config.title}</h2>
          </div>
          <button class="icon-button" data-close-scanner type="button" title="Fechar">${icon("logout", 18)}</button>
        </div>
        <div class="camera-shell">
          <div id="${this.readerId}" class="html5-reader"></div>
          <div class="scan-frame" aria-hidden="true"><span></span></div>
        </div>
        <p class="muted scanner-message">${this.config.message}</p>
        <form class="manual-code-form">
          <input name="code" autocomplete="off" autocapitalize="off" inputmode="text" placeholder="${this.config.manualPlaceholder}" />
          <button class="button primary" type="submit">${icon("scan", 18)} ${this.config.submitLabel}</button>
        </form>
      </div>
    `;

    document.body.appendChild(this.modal);
    this.bind(this.modal.querySelector("[data-close-scanner]"), "click", () => this.close());
    this.bind(this.modal.querySelector(".manual-code-form"), "submit", (event) => {
      event.preventDefault();
      this.finish(new FormData(event.currentTarget).get("code"));
    });
    this.bind(document, "keydown", (event) => {
      if (event.key === "Escape") this.close();
    });
    this.bind(window, "estoq:close-modal", () => this.close());
    this.bind(window, "hashchange", () => this.close({ notify: false }));
    this.bind(window, "pagehide", () => this.close({ notify: false }));
    this.bind(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden") this.close({ notify: false });
    });
  }

  bind(target, event, handler) {
    if (!target) return;
    target.addEventListener(event, handler);
    this.listeners.push(() => target.removeEventListener(event, handler));
  }

  setMessage(message) {
    const messageElement = this.modal?.querySelector(".scanner-message");
    if (messageElement) messageElement.textContent = message;
  }

  async start() {
    if (!this.modal || this.started || this.stopping) return;

    try {
      this.setMessage("Solicitando permissão da câmera...");
      if (!isSecureCameraContext()) {
        throw new Error("Ambiente inseguro");
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Câmera indisponível");
      }

      await loadHtml5Qrcode();
      if (!this.modal || !document.getElementById(this.readerId)) return;

      const options = { verbose: false };
      const formatsToSupport = scannerFormats();
      if (formatsToSupport?.length) options.formatsToSupport = formatsToSupport;

      this.reader = new window.Html5Qrcode(this.readerId, options);
      const cameras = await window.Html5Qrcode.getCameras();
      const camera = pickBackCamera(cameras);

      if (!camera && cameras.length === 0) {
        throw new Error("Nenhuma câmera encontrada");
      }

      const cameraConfig = camera?.id ? { deviceId: { exact: camera.id } } : { facingMode: "environment" };
      await this.reader.start(
        cameraConfig,
        {
          fps: 10,
          qrbox: qrcodeRegion,
          aspectRatio: 1.7777778,
          disableFlip: false,
        },
        (decodedText) => this.finish(decodedText),
        () => {}
      );

      this.started = true;
      this.setMessage("Câmera ativa. Aponte para o código e mantenha firme por alguns segundos.");
    } catch (error) {
      resetLibraryPromiseOnFailure();
      const nativeStarted = await this.startNativeFallback().catch(() => false);
      if (nativeStarted) return;

      const message = cameraErrorMessage(error);
      this.setMessage(`${message} Você também pode digitar o código manualmente abaixo.`);
      this.onScanError(message, error);
    }
  }

  async startNativeFallback() {
    const detector = await createNativeBarcodeDetector();
    if (!detector || !this.modal || !document.getElementById(this.readerId)) return false;

    this.setMessage("Abrindo leitor compatível com Chrome. Permita a câmera e aponte para o código.");
    this.nativeStream = await getCameraStream();

    const readerElement = document.getElementById(this.readerId);
    if (!readerElement) return false;

    const video = document.createElement("video");
    video.setAttribute("playsinline", "");
    video.muted = true;
    video.autoplay = true;
    video.srcObject = this.nativeStream;
    readerElement.replaceChildren(video);
    this.nativeVideo = video;

    await video.play();
    this.started = true;
    this.setMessage("Câmera ativa. Aponte para o QR Code ou código de barras.");

    const detect = async () => {
      if (!this.started || this.scanned || !this.nativeVideo) return;

      try {
        const codes = await detector.detect(this.nativeVideo);
        const code = codes?.[0]?.rawValue;
        if (code) {
          this.finish(code);
          return;
        }
      } catch {
        this.setMessage("Não foi possível ler automaticamente. Aproxime o código ou use o campo manual.");
      }

      this.nativeFrame = requestAnimationFrame(detect);
    };

    this.nativeFrame = requestAnimationFrame(detect);
    return true;
  }

  async stop() {
    if (this.stopping) return;
    this.stopping = true;

    try {
      if (this.reader) {
        if (this.reader.isScanning) {
          await this.reader.stop();
        }
        await this.reader.clear();
      }
    } catch {
      // A biblioteca pode lançar erro se a câmera já foi encerrada pelo navegador.
    } finally {
      if (this.nativeFrame) {
        cancelAnimationFrame(this.nativeFrame);
        this.nativeFrame = null;
      }
      if (this.nativeStream) {
        this.nativeStream.getTracks().forEach((track) => track.stop());
        this.nativeStream = null;
      }
      this.nativeVideo = null;
      this.reader = null;
      this.started = false;
      this.stopping = false;
    }
  }

  async finish(value) {
    const code = normalizeCode(value);
    if (!code || this.scanned) return;

    this.scanned = true;
    await this.close({ notify: false });
    this.onScanSuccess(code);
  }

  async close({ notify = true, keepInstance = false } = {}) {
    await this.stop();
    this.listeners.forEach((remove) => remove());
    this.listeners = [];
    this.modal?.remove();
    this.modal = null;

    if (!keepInstance && activeScanner === this) activeScanner = null;
    if (notify) this.onClose();
  }
}

export function openScanner(onDetect, options = {}) {
  toast("Abrindo leitor de código...", "success");
  const scanner = new BarcodeScannerModal({
    ...options,
    open: true,
    onScanSuccess: onDetect,
    onScanError: (message) => {
      if (options.onScanError) {
        options.onScanError(message);
        return;
      }
      toast(message, "warning");
    },
  });

  return scanner;
}
