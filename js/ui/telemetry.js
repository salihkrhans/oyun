// Canlı Algoritma Telemetrisi Paneli Yöneticisi

function formatMs(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '—';
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 10) return `${ms.toFixed(1)} ms`;
  return `${Math.round(ms)} ms`;
}

function formatInt(val) {
  if (typeof val !== 'number' || Number.isNaN(val)) return '—';
  return val.toLocaleString('tr-TR');
}

export class TelemetryPanel {
  constructor() {
    this.elSizeTag = document.getElementById('tel-size-tag');
    this.elProof = document.getElementById('tel-proof');
    this.elProofText = document.getElementById('tel-proof-text');
    this.elSlaTag = document.getElementById('tel-sla-tag');
    this.elGenMs = document.getElementById('tel-gen-ms');
    this.elBacktracks = document.getElementById('tel-backtracks');
    this.elRefinements = document.getElementById('tel-refinements');
    this.elNodes = document.getElementById('tel-nodes');
    this.elVerify = document.getElementById('tel-verify');
    this.elRuntime = document.getElementById('tel-runtime');
    this.elSeed = document.getElementById('tel-seed');
    this.elRestarts = document.getElementById('tel-restarts');
  }

  setLoading(diffConfig) {
    this.elSizeTag.textContent = diffConfig.badge;
    this.elProof.classList.add('pending');
    this.elProofText.textContent = `${diffConfig.badge} benzersiz harita üretiliyor...`;
    this.elSlaTag.textContent = `SLA < ${diffConfig.slaMs} ms`;
    this.elGenMs.textContent = '…';
    this.elGenMs.className = 'metric-value';
  }

  update(diffConfig, puzzle, runtimeLabel) {
    const t = puzzle.telemetry;
    const withinSla = t.generationMs <= diffConfig.slaMs;

    this.elSizeTag.textContent = `${diffConfig.badge} • ${diffConfig.label}`;
    this.elProof.classList.remove('pending');
    this.elProofText.textContent = t.uniqueProven
      ? '✓ Tekil Çözüm Kanıtlandı (1/1)'
      : 'Doğrulanamadı';
    this.elSlaTag.textContent = withinSla
      ? `SLA Uygun (< ${diffConfig.slaMs} ms)`
      : `SLA Üstü (> ${diffConfig.slaMs} ms)`;

    this.elGenMs.textContent = formatMs(t.generationMs);
    this.elGenMs.className = `metric-value ${withinSla ? 'sla-ok' : 'sla-warn'}`;

    this.elBacktracks.textContent = formatInt(t.totalBacktracks);
    this.elRefinements.textContent = `${formatInt(t.solverCalls)} / ${formatInt(t.refinementSteps)}`;
    this.elNodes.textContent = formatInt(t.totalNodes);
    this.elVerify.textContent = `${formatMs(t.verifyMs)} (${formatInt(t.finalBacktracks)} bt)`;
    this.elRuntime.textContent = runtimeLabel;
    this.elSeed.textContent = `#${puzzle.seed.toString(16).toUpperCase().padStart(8, '0')}`;
    this.elRestarts.textContent = String(t.restarts);
  }
}
