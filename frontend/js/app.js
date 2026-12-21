// Global SkyView Application Controller

let appConfig = null;
let camerasList = [];
let skyViewer = null;
let calibrationStudio = null;
let currentUnitSystem = localStorage.getItem('skyview_unit_system') || 'metric'; // 'metric' or 'us'

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

document.addEventListener('DOMContentLoaded', async () => {
  initNightMode();
  initTabs();
  initUnitSystem();

  skyViewer = new SkyViewer('sky-canvas');
  calibrationStudio = new CalibrationStudio('calib-canvas');
  skyViewer.setUnitSystem(currentUnitSystem);

  await loadSystemConfig();
  await loadCameras();

  initCalibrationEvents();
  initActionButtons();
  initSettingsEvents();
  initModalEvents();
  initModeSwitcher();
  initGeolocationControls();
  initMetarTester();
  initDiagnosticsControls();
  startTrackingPoller();

  // Start live sky view
  skyViewer.start();
  updateTelemetry();
  setInterval(updateTelemetry, 5000);
});

// Unit system initialization and formatting helpers
function initUnitSystem() {
  const btnMetric = document.getElementById('btn-unit-metric');
  const btnUs = document.getElementById('btn-unit-us');
  const selectUnit = document.getElementById('set-unit-system');

  const setUnit = (unit, syncSelect = true) => {
    currentUnitSystem = unit;
    localStorage.setItem('skyview_unit_system', unit);

    if (btnMetric && btnUs) {
      if (unit === 'metric') {
        btnMetric.classList.add('active');
        btnUs.classList.remove('active');
      } else {
        btnUs.classList.add('active');
        btnMetric.classList.remove('active');
      }
    }

    if (syncSelect && selectUnit) {
      selectUnit.value = unit;
    }

    const elevLabel = document.getElementById('label-elevation-unit');
    if (elevLabel) elevLabel.textContent = unit === 'metric' ? 'meters' : 'feet';

    const adsbRangeLabel = document.getElementById('label-adsb-range-unit');
    if (adsbRangeLabel) adsbRangeLabel.textContent = unit === 'metric' ? 'km' : 'miles';
    // Convert the displayed Max Range value when the unit system changes (stored value is always km)
    const rangeInput = document.getElementById('set-adsb-max-range');
    if (rangeInput && rangeInput.dataset.unit && rangeInput.dataset.unit !== unit && rangeInput.value !== '') {
      const v = parseFloat(rangeInput.value);
      if (!Number.isNaN(v)) {
        rangeInput.value = Math.round(unit === 'us' ? v * 0.621371 : v / 0.621371);
      }
    }
    if (rangeInput) rangeInput.dataset.unit = unit;

    if (skyViewer) {
      skyViewer.setUnitSystem(unit);
    }
    updateTelemetry();
    if (window.lastTargets) {
      updateTargetsList(window.lastTargets);
    }
  };

  btnMetric?.addEventListener('click', () => {
    setUnit('metric');
    showToast('Display units set to Metric (km, m, km/h)', 'info');
  });

  btnUs?.addEventListener('click', () => {
    setUnit('us');
    showToast('Display units set to US Customary (mi, ft, mph / kts)', 'info');
  });

  selectUnit?.addEventListener('change', (e) => {
    setUnit(e.target.value, false);
  });

  setUnit(currentUnitSystem);
}

// Distance / altitude formatting helper
function formatElevation(meters) {
  if (currentUnitSystem === 'us') {
    const feet = Math.round(meters * 3.28084);
    return `${feet} ft`;
  }
  return `${Math.round(meters)} m`;
}

function formatAltitude(altMeters, altFt) {
  if (currentUnitSystem === 'us') {
    const ft = altFt != null ? altFt : Math.round(altMeters * 3.28084);
    return `${ft.toLocaleString()} ft`;
  }
  const m = altMeters != null ? altMeters : Math.round(altFt * 0.3048);
  return `${m.toLocaleString()} m`;
}

function formatSpeed(speedKts) {
  if (currentUnitSystem === 'us') {
    const mph = Math.round(speedKts * 1.15078);
    return `${speedKts} kts (${mph} mph)`;
  }
  const kmh = Math.round(speedKts * 1.852);
  return `${kmh} km/h (${speedKts} kts)`;
}

function formatRange(rangeKm) {
  if (currentUnitSystem === 'us') {
    const miles = (rangeKm * 0.621371).toFixed(1);
    return `${miles} mi`;
  }
  return `${rangeKm.toFixed(1)} km`;
}


// Toast notification helper
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// Night mode toggle
function initNightMode() {
  const btn = document.getElementById('btn-night-mode');
  const isNight = localStorage.getItem('skyview_night_mode') === 'true';
  if (isNight) document.body.classList.add('theme-night-red');

  btn?.addEventListener('click', () => {
    const active = document.body.classList.toggle('theme-night-red');
    localStorage.setItem('skyview_night_mode', active);
  });
}

// Tab navigation
function initTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      tabButtons.forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const targetId = btn.getAttribute('data-tab');
      document.getElementById(targetId)?.classList.add('active');

      if (targetId === 'tab-skyview') {
        skyViewer.render();
      } else if (targetId === 'tab-calibration') {
        calibrationStudio.render();
      } else if (targetId === 'tab-gallery') {
        loadGallery();
      }
    });
  });

  // Gallery subtabs
  const subtabs = document.querySelectorAll('.gallery-subtab');
  subtabs.forEach(st => {
    st.addEventListener('click', () => {
      subtabs.forEach(s => s.classList.remove('active'));
      document.querySelectorAll('.gallery-content').forEach(c => c.classList.remove('active'));

      st.classList.add('active');
      const subtargetId = st.getAttribute('data-subtab');
      document.getElementById(subtargetId)?.classList.add('active');
    });
  });
}

// Config & Cameras API
async function loadSystemConfig() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      appConfig = await res.json();
      populateSettingsForm();
      if (typeof window.syncModeUI === 'function') {
        window.syncModeUI(appConfig.mode);
      }
    }
  } catch (e) {
    showToast('Failed to load system configuration', 'error');
  }
}

async function loadCameras() {
  try {
    const res = await fetch('/api/cameras');
    if (!res.ok) return;

    camerasList = await res.json();
    if (appConfig) {
      appConfig.cameras = camerasList.map(c => c.config);
    }
    document.getElementById('camera-count-badge').textContent = camerasList.length;

    renderCamerasList();
    renderMiniCameraList();
    populateCalibrationCameraSelect();

    if (camerasList.length > 0) {
      if (!calibrationStudio.activeCamera) {
        calibrationStudio.setCamera(camerasList[0].config);
      } else {
        const updated = camerasList.find(c => c.config.id === calibrationStudio.activeCamera.id);
        if (updated) {
          calibrationStudio.activeCamera = updated.config;
          calibrationStudio.flipH = updated.config.flip_horizontal ?? false;
          calibrationStudio.flipV = updated.config.flip_vertical ?? false;
          const chkH = document.getElementById('calib-flip-h');
          if (chkH) chkH.checked = calibrationStudio.flipH;
          const chkV = document.getElementById('calib-flip-v');
          if (chkV) chkV.checked = calibrationStudio.flipV;
        }
      }
    }
  } catch (e) {
    console.error("Failed to load cameras:", e);
  }
}

function renderMiniCameraList() {
  const container = document.getElementById('sidebar-camera-list');
  if (!container) return;

  container.innerHTML = '';
  camerasList.forEach(item => {
    const cam = item.config;
    const row = document.createElement('div');
    row.className = 'mini-cam-row';
    row.innerHTML = `
      <span>${escapeHtml(cam.name)}</span>
      <span style="color:var(--text-dim);font-family:var(--font-mono);">${escapeHtml(cam.extrinsics.azimuth_deg)}° Az / ${escapeHtml(cam.extrinsics.altitude_deg)}° Alt</span>
    `;
    container.appendChild(row);
  });
}

function renderCamerasList() {
  const container = document.getElementById('cameras-grid');
  if (!container) return;

  container.innerHTML = '';
  camerasList.forEach(item => {
    const cam = item.config;
    const card = document.createElement('div');
    card.className = 'camera-card';
    const safeId = escapeHtml(cam.id);
    const safeName = escapeHtml(cam.name);
    const safeType = escapeHtml(cam.source_type);
    const safeLens = escapeHtml(cam.intrinsics.lens_model);
    card.innerHTML = `
      <img src="/api/cameras/${encodeURIComponent(cam.id)}/frame?t=${Date.now()}" class="camera-preview-thumb" alt="${safeName}">
      <div class="camera-card-body">
        <div class="camera-card-title">
          <span>${safeName}</span>
          <span class="status-indicator online"></span>
        </div>
        <div class="camera-meta">
          <div>ID: ${safeId} | Type: ${safeType}</div>
          <div>Pointing: ${escapeHtml(cam.extrinsics.azimuth_deg)}° Az, ${escapeHtml(cam.extrinsics.altitude_deg)}° Alt, ${escapeHtml(cam.extrinsics.roll_deg)}° Roll</div>
          <div>Lens: ${safeLens} (${escapeHtml(cam.intrinsics.fov_deg)}° FOV)</div>
        </div>
        <div class="camera-actions" style="flex-wrap: wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-action="auto-solve" style="background:linear-gradient(135deg, #2563eb, #7c3aed);">✨ Auto-Solve</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="calibrate">Calibrate</button>
          <button type="button" class="btn btn-outline btn-sm ${cam.flip_horizontal ? 'active' : ''}" data-action="flip-h" style="${cam.flip_horizontal ? 'background:rgba(6,182,212,0.22);border-color:var(--accent-cyan);color:var(--accent-cyan);font-weight:600;' : ''}" title="Mirror camera projection on sky dome horizontally (left-to-right)">↔️ ${cam.flip_horizontal ? 'Flip H: ON' : 'Flip H'}</button>
          <button type="button" class="btn btn-outline btn-sm ${cam.flip_vertical ? 'active' : ''}" data-action="flip-v" style="${cam.flip_vertical ? 'background:rgba(6,182,212,0.22);border-color:var(--accent-cyan);color:var(--accent-cyan);font-weight:600;' : ''}" title="Invert camera projection on sky dome vertically (upside-down)">↕️ ${cam.flip_vertical ? 'Flip V: ON' : 'Flip V'}</button>
          <button type="button" class="btn btn-outline btn-sm" data-action="delete" style="color:var(--accent-danger);">Delete</button>
        </div>
      </div>
    `;
    card.querySelector('[data-action="auto-solve"]')?.addEventListener('click', () => window.quickAutoCalibrateCamera(cam.id));
    card.querySelector('[data-action="calibrate"]')?.addEventListener('click', () => window.openCalibrationFor(cam.id));
    card.querySelector('[data-action="flip-h"]')?.addEventListener('click', (e) => window.toggleCameraFlip(cam.id, 'horizontal', e.currentTarget));
    card.querySelector('[data-action="flip-v"]')?.addEventListener('click', (e) => window.toggleCameraFlip(cam.id, 'vertical', e.currentTarget));
    card.querySelector('[data-action="delete"]')?.addEventListener('click', () => window.deleteCameraFeed(cam.id));
    container.appendChild(card);
  });
}

window.toggleCameraFlip = async function(cameraId, axis, btnElement) {
  if (btnElement) {
    btnElement.disabled = true;
    btnElement.style.opacity = '0.5';
  }
  try {
    const res = await fetch(`/api/cameras/${cameraId}/flip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ axis: axis })
    });
    if (res.ok) {
      const data = await res.json();
      const stateH = data.flip_horizontal ? 'ON' : 'OFF';
      const stateV = data.flip_vertical ? 'ON' : 'OFF';
      const camName = data.camera?.name || cameraId;
      showToast(`${camName} flipped! H-Flip: ${stateH}, V-Flip: ${stateV}`, 'success');
      await loadCameras();
      skyViewer?.fetchFrame();
    } else {
      showToast('Failed to toggle camera flip', 'error');
    }
  } catch (err) {
    showToast(`Error toggling camera flip: ${err.message}`, 'error');
  } finally {
    if (btnElement) {
      btnElement.disabled = false;
      btnElement.style.opacity = '1.0';
    }
  }
};

window.quickAutoCalibrateCamera = async function(cameraId) {
  const target = camerasList.find(c => c.config.id === cameraId);
  const name = target ? target.config.name : cameraId;
  showToast(`Starting auto-plate solve for ${name}...`, 'info');
  try {
    const res = await fetch('/api/calibration/auto_solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ camera_id: cameraId, apply_to_camera: true, force: true })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      const errMsg = data.message || data.error || (data.results && data.results[cameraId]?.error) || "Auto-calibration failed.";
      showToast(`Auto-solve failed: ${errMsg}`, 'error');
      return;
    }
    const camRes = (data.results && data.results[cameraId]) ? data.results[cameraId] : data;
    showToast(`✓ Auto-calibrated ${name}! Az: ${camRes.azimuth_deg}°, Alt: ${camRes.altitude_deg}°, RMS: ${camRes.rms_error_px}px (${camRes.match_count || camRes.matched_stars?.length} stars)`, 'success');
    await loadCameras();
    skyViewer.render();
  } catch (e) {
    showToast(`Network error auto-calibrating: ${e.message}`, 'error');
  }
};

function populateCalibrationCameraSelect() {
  const sel = document.getElementById('calib-camera-select');
  if (!sel) return;

  sel.innerHTML = '';
  camerasList.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item.config.id;
    opt.textContent = `${item.config.name} (${item.config.id})`;
    sel.appendChild(opt);
  });
}

window.openCalibrationFor = function(cameraId) {
  const target = camerasList.find(c => c.config.id === cameraId);
  if (target) {
    document.querySelector('.tab-btn[data-tab="tab-calibration"]')?.click();
    document.getElementById('calib-camera-select').value = cameraId;
    calibrationStudio.setCamera(target.config);
  }
};

window.deleteCameraFeed = async function(cameraId) {
  if (!confirm(`Are you sure you want to delete camera '${cameraId}'?`)) return;
  try {
    const res = await fetch(`/api/cameras/${cameraId}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Camera deleted successfully', 'success');
      await loadCameras();
      skyViewer.render();
    }
  } catch (e) {
    showToast('Failed to delete camera', 'error');
  }
};

// Calibration Studio UI events
function initCalibrationEvents() {
  document.getElementById('calib-camera-select')?.addEventListener('change', (e) => {
    const target = camerasList.find(c => c.config.id === e.target.value);
    if (target) calibrationStudio.setCamera(target.config);
  });

  document.getElementById('btn-calib-grab-frame')?.addEventListener('click', () => {
    if (calibrationStudio.activeCamera) {
      calibrationStudio.loadCameraTestFrame(calibrationStudio.activeCamera.id);
      showToast('Latest frame grabbed', 'info');
    }
  });

  document.getElementById('btn-calib-test-shot')?.addEventListener('click', async () => {
    if (!calibrationStudio.activeCamera) return;
    try {
      const res = await fetch(`/api/cameras/${calibrationStudio.activeCamera.id}/test_shot`, { method: 'POST' });
      if (res.ok) {
        showToast('Snapshot saved to test_shots directory', 'success');
      }
    } catch (e) {
      showToast('Failed to save snapshot', 'error');
    }
  });

  const calibTimeInput = document.getElementById('calib-time-input');
  if (calibTimeInput && !calibTimeInput.value) {
    calibTimeInput.value = new Date().toISOString().slice(0, 16);
  }

  document.getElementById('btn-calib-time-now')?.addEventListener('click', () => {
    const now = new Date();
    document.getElementById('calib-time-input').value = now.toISOString().slice(0, 16);
    calibrationStudio.fetchStars();
  });

  document.getElementById('calib-time-input')?.addEventListener('change', () => {
    calibrationStudio.fetchStars();
  });

  // Sliders real-time binding
  const bindSlider = (id, valId, prop, isFloat = true, step = 1) => {
    const slider = document.getElementById(id);
    const label = document.getElementById(valId);
    slider?.addEventListener('input', (e) => {
      const val = isFloat ? parseFloat(e.target.value) : parseInt(e.target.value);
      label.textContent = isFloat ? `${val.toFixed(step === 0.01 ? 2 : 1)}°` : `${val}`;
      if (step === 0.01) label.textContent = val.toFixed(2);
      calibrationStudio[prop] = val;
      calibrationStudio.render();
    });
  };

  bindSlider('slider-azimuth', 'val-azimuth', 'azimuth');
  bindSlider('slider-altitude', 'val-altitude', 'altitude');
  bindSlider('slider-roll', 'val-roll', 'roll');
  bindSlider('slider-fov', 'val-fov', 'fov');
  bindSlider('slider-k1', 'val-k1', 'k1', true, 0.01);

  document.getElementById('calib-lens-model')?.addEventListener('change', (e) => {
    calibrationStudio.lensModel = e.target.value;
    calibrationStudio.render();
  });

  // Toggles
  document.getElementById('calib-toggle-stars')?.addEventListener('change', (e) => {
    calibrationStudio.showStars = e.target.checked;
    calibrationStudio.render();
  });
  document.getElementById('calib-toggle-constellations')?.addEventListener('change', (e) => {
    calibrationStudio.showConstellations = e.target.checked;
    calibrationStudio.render();
  });
  document.getElementById('calib-toggle-names')?.addEventListener('change', (e) => {
    calibrationStudio.showStarNames = e.target.checked;
    calibrationStudio.render();
  });
  document.getElementById('calib-toggle-horizon')?.addEventListener('change', (e) => {
    calibrationStudio.showHorizon = e.target.checked;
    calibrationStudio.render();
  });
  document.getElementById('calib-toggle-mask')?.addEventListener('change', (e) => {
    calibrationStudio.showMask = e.target.checked;
    calibrationStudio.render();
  });

  document.getElementById('calib-flip-h')?.addEventListener('change', (e) => {
    calibrationStudio.flipH = e.target.checked;
  });
  document.getElementById('calib-flip-v')?.addEventListener('change', (e) => {
    calibrationStudio.flipV = e.target.checked;
  });

  // Star Matching
  document.getElementById('btn-detect-stars')?.addEventListener('click', async () => {
    if (!calibrationStudio.activeCamera) return;
    try {
      const res = await fetch('/api/calibration/detect_stars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ camera_id: calibrationStudio.activeCamera.id })
      });
      if (res.ok) {
        const data = await res.json();
        showToast(`Detected ${data.count} star peaks!`, 'success');
      }
    } catch (e) {
      showToast('Error detecting stars', 'error');
    }
  });

  document.getElementById('btn-solve-pose')?.addEventListener('click', async () => {
    const sol = await calibrationStudio.solvePose();
    if (sol && sol.success) {
      showToast(`Pose solved! RMS Error: ${sol.rms_error_px} px`, 'success');
    }
  });

  document.getElementById('btn-calib-auto-solve')?.addEventListener('click', async () => {
    await calibrationStudio.autoPlateSolve();
  });

  // AI Vision Auto-Mask
  document.getElementById('btn-auto-mask-ai')?.addEventListener('click', async () => {
    await calibrationStudio.autoMaskAI();
  });

  // Mask drawing, auto-detection & auto ground mask
  document.getElementById('btn-auto-detect-obstacles')?.addEventListener('click', async () => {
    await calibrationStudio.autoDetectObstacles();
  });

  document.getElementById('btn-auto-mask-ground')?.addEventListener('click', () => {
    calibrationStudio.autoMaskGround();
    showToast('Sub-horizon ground (<0° Alt) added as obstacle', 'info');
  });

  // Manual Mask Tools: Brush, Eraser, Polygon
  const btnBrush = document.getElementById('btn-mask-tool-brush');
  const btnEraser = document.getElementById('btn-mask-tool-eraser');
  const btnPoly = document.getElementById('btn-start-mask');
  const sliderBrushSize = document.getElementById('slider-brush-size');
  const labelBrushSize = document.getElementById('label-brush-size');

  function updateMaskToolButtons(activeMode) {
    if (btnBrush) {
      if (activeMode === 'brush') {
        btnBrush.classList.replace('btn-secondary', 'btn-primary');
      } else {
        btnBrush.classList.replace('btn-primary', 'btn-secondary');
      }
    }
    if (btnEraser) {
      if (activeMode === 'eraser') {
        btnEraser.classList.replace('btn-secondary', 'btn-primary');
      } else {
        btnEraser.classList.replace('btn-primary', 'btn-secondary');
      }
    }
    if (btnPoly) {
      if (activeMode === 'polygon') {
        btnPoly.classList.replace('btn-secondary', 'btn-primary');
      } else {
        btnPoly.classList.replace('btn-primary', 'btn-secondary');
        btnPoly.textContent = '📐 Polygon';
      }
    }
  }

  btnBrush?.addEventListener('click', () => {
    if (calibrationStudio.maskToolMode === 'brush') {
      calibrationStudio.setMaskTool('none');
      updateMaskToolButtons('none');
      showToast('Brush deactivated', 'info');
    } else {
      calibrationStudio.setMaskTool('brush');
      updateMaskToolButtons('brush');
      showToast('Brush active: Paint over trees/poles in viewport', 'info');
    }
  });

  btnEraser?.addEventListener('click', () => {
    if (calibrationStudio.maskToolMode === 'eraser') {
      calibrationStudio.setMaskTool('none');
      updateMaskToolButtons('none');
      showToast('Eraser deactivated', 'info');
    } else {
      calibrationStudio.setMaskTool('eraser');
      updateMaskToolButtons('eraser');
      showToast('Eraser active: Drag over painted areas to erase', 'info');
    }
  });

  sliderBrushSize?.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10) || 25;
    if (labelBrushSize) labelBrushSize.textContent = `${val}px`;
    calibrationStudio.setBrushSize(val);
  });

  btnPoly?.addEventListener('click', (e) => {
    if (!calibrationStudio.isDrawingMask) {
      calibrationStudio.setMaskTool('polygon');
      updateMaskToolButtons('polygon');
      e.target.textContent = 'Finish Obstacle';
      showToast('Click points around obstacle in viewport', 'info');
    } else {
      if (calibrationStudio.drawingObstaclePoints.length >= 3) {
        calibrationStudio.obstacles.push({
          id: `obs_${Date.now()}`,
          label: `Obstacle #${calibrationStudio.obstacles.length + 1}`,
          points: [...calibrationStudio.drawingObstaclePoints]
        });
        showToast('Obstacle polygon added', 'success');
      } else if (calibrationStudio.drawingObstaclePoints.length > 0) {
        showToast('Obstacle requires at least 3 points', 'warning');
      }
      calibrationStudio.setMaskTool('none');
      updateMaskToolButtons('none');
      calibrationStudio.renderObstacleList();
      calibrationStudio.render();
    }
  });

  document.getElementById('btn-clear-mask')?.addEventListener('click', () => {
    calibrationStudio.obstacles = [];
    calibrationStudio.drawingObstaclePoints = [];
    calibrationStudio.setMaskTool('none');
    updateMaskToolButtons('none');
    if (calibrationStudio.brushCanvas && calibrationStudio.brushCtx) {
      calibrationStudio.brushCtx.clearRect(0, 0, calibrationStudio.brushCanvas.width, calibrationStudio.brushCanvas.height);
    }
    calibrationStudio.renderObstacleList();
    calibrationStudio.render();
    showToast('All obstacles cleared', 'info');
  });

  // Save Calibration
  document.getElementById('btn-save-camera-calib')?.addEventListener('click', async () => {
    if (!calibrationStudio.activeCamera) return;

    const cam = calibrationStudio.activeCamera;
    cam.extrinsics.azimuth_deg = calibrationStudio.azimuth;
    cam.extrinsics.altitude_deg = calibrationStudio.altitude;
    cam.extrinsics.roll_deg = calibrationStudio.roll;
    cam.intrinsics.fov_deg = calibrationStudio.fov;
    cam.intrinsics.lens_model = calibrationStudio.lensModel;
    cam.intrinsics.k1 = calibrationStudio.k1;

    // Save multi-obstacle polygons and tracking-only mode
    cam.polygon_masks = calibrationStudio.obstacles.map(o => o.points);
    cam.polygon_mask = calibrationStudio.obstacles.length > 0 ? [...calibrationStudio.obstacles[0].points] : [];
    cam.mask_tracking_only = document.getElementById('calib-mask-tracking-only')?.checked ?? true;
    cam.flip_horizontal = calibrationStudio.flipH ?? false;
    cam.flip_vertical = calibrationStudio.flipV ?? false;

    try {
      const res = await fetch(`/api/cameras/${cam.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cam)
      });
      if (res.ok) {
        showToast(`Saved calibration for ${cam.name}! Dome updated.`, 'success');
        await loadCameras();
        skyViewer.render();
      } else {
        throw new Error('Save failed');
      }
    } catch (e) {
      showToast('Failed to save calibration', 'error');
    }
  });
}

// Action buttons (Snapshot, Timelapse, Keogram, Startrails)
function initActionButtons() {
  document.getElementById('btn-capture-now')?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/pipeline/capture_now', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        showToast(`Stitched snapshot saved: ${data.filename}`, 'success');
      }
    } catch (e) {
      showToast('Failed to capture snapshot', 'error');
    }
  });

  document.getElementById('btn-trigger-timelapse')?.addEventListener('click', async () => {
    showToast('Generating MP4 Timelapse in background...', 'info');
    try {
      const res = await fetch('/api/pipeline/generate_timelapse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fps: appConfig?.pipeline?.timelapse_fps || 25 })
      });
      if (res.ok) {
        showToast('Timelapse generated successfully! Check Archive tab.', 'success');
      } else {
        const err = await res.json();
        showToast(err.detail || 'Timelapse failed', 'error');
      }
    } catch (e) {
      showToast('Error generating timelapse', 'error');
    }
  });

  document.getElementById('btn-trigger-keogram')?.addEventListener('click', async () => {
    showToast('Generating Keogram...', 'info');
    try {
      const res = await fetch('/api/pipeline/generate_keogram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slice_width: 2 })
      });
      if (res.ok) {
        showToast('Keogram generated successfully! Check Archive tab.', 'success');
      } else {
        const err = await res.json();
        showToast(err.detail || 'Keogram failed', 'error');
      }
    } catch (e) {
      showToast('Error generating keogram', 'error');
    }
  });

  document.getElementById('btn-trigger-startrails')?.addEventListener('click', async () => {
    showToast('Stacking Startrails...', 'info');
    try {
      const res = await fetch('/api/pipeline/generate_startrails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threshold: appConfig?.pipeline?.startrails_threshold ?? 0.05 })
      });
      if (res.ok) {
        showToast('Startrails image created! Check Archive tab.', 'success');
      } else {
        const err = await res.json();
        showToast(err.detail || 'Startrails failed', 'error');
      }
    } catch (e) {
      showToast('Error stacking startrails', 'error');
    }
  });

  document.getElementById('toggle-tracking')?.addEventListener('change', (e) => {
    skyViewer.showTracking = e.target.checked;
    skyViewer.render();
  });

  document.getElementById('toggle-annotations')?.addEventListener('change', (e) => {
    skyViewer.showAnnotations = e.target.checked;
    skyViewer.fetchFrame();
  });

  document.getElementById('toggle-constellations')?.addEventListener('change', (e) => {
    skyViewer.showConstellations = e.target.checked;
    skyViewer.render();
  });

  // Timestamp and Time Standard (Zulu vs Local)
  const toggleTimestampEl = document.getElementById('toggle-timestamp');
  toggleTimestampEl?.addEventListener('change', (e) => {
    skyViewer.setShowTimestamp(e.target.checked);
    const cbSettings = document.getElementById('set-overlay-timestamp');
    if (cbSettings) cbSettings.checked = e.target.checked;
  });

  const btnZulu = document.getElementById('btn-time-zulu');
  const btnLocal = document.getElementById('btn-time-local');
  const selectTimeFormat = document.getElementById('set-time-format');

  const setTimeStandard = (fmt, syncSettings = true) => {
    skyViewer.setTimeFormat(fmt);
    localStorage.setItem('skyview_time_format', fmt);

    if (btnZulu && btnLocal) {
      if (fmt === 'zulu') {
        btnZulu.classList.add('active');
        btnLocal.classList.remove('active');
      } else {
        btnLocal.classList.add('active');
        btnZulu.classList.remove('active');
      }
    }

    if (syncSettings && selectTimeFormat) {
      selectTimeFormat.value = fmt;
    }
    showToast(`Time standard switched to ${fmt === 'zulu' ? 'Zulu Time (UTC / Z)' : 'Local Observer Time'}`, 'info');
  };

  btnZulu?.addEventListener('click', () => setTimeStandard('zulu'));
  btnLocal?.addEventListener('click', () => setTimeStandard('local'));
  selectTimeFormat?.addEventListener('change', (e) => setTimeStandard(e.target.value, false));

  document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
    const canvas = document.getElementById('sky-canvas');
    if (!document.fullscreenElement) {
      canvas.requestFullscreen().catch(err => alert(`Fullscreen error: ${err.message}`));
    } else {
      document.exitFullscreen();
    }
  });

  document.getElementById('btn-quick-flip-feed')?.addEventListener('click', async () => {
    const targetCam = camerasList.find(c => c.config.enabled) || camerasList[0];
    if (targetCam) {
      const btn = document.getElementById('btn-quick-flip-feed');
      await window.toggleCameraFlip(targetCam.config.id, 'horizontal', btn);
    } else {
      showToast('No cameras configured to flip', 'warning');
    }
  });

  initZoomControls();
  initDvrControls();
}

// Canvas Pan, Zoom & Rotation HUD controls
function initZoomControls() {
  document.getElementById('btn-drag-mode')?.addEventListener('click', () => {
    skyViewer?.toggleDragMode();
    const mode = skyViewer?.dragMode;
    if (mode === 'smart') {
      showToast('Drag Mode: Dual-Zone (Inside Dome: Pan ✋ | Outside: Rotate 🔄)', 'info');
    } else if (mode === 'smart_reverse') {
      showToast('Drag Mode: Inverted Dual-Zone (Inside Dome: Rotate 🔄 | Outside: Pan ✋)', 'info');
    } else if (mode === 'rotate') {
      showToast('Drag Mode: Rotate Dome Everywhere 🔄', 'info');
    } else {
      showToast('Drag Mode: Pan / Translate Everywhere ✋', 'info');
    }
  });

  document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
    skyViewer?.zoomIn();
  });

  document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
    skyViewer?.zoomOut();
  });

  document.getElementById('btn-rotate-ccw')?.addEventListener('click', () => {
    skyViewer?.rotateBy(-15);
  });

  document.getElementById('btn-rotate-cw')?.addEventListener('click', () => {
    skyViewer?.rotateBy(15);
  });

  document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
    skyViewer?.resetZoom();
  });
}

// DVR Playback & Time-Shift Rewind Controls
function initDvrControls() {
  const btnPlayPause = document.getElementById('btn-dvr-play-pause');
  const btnRewind30 = document.getElementById('btn-dvr-rewind-30');
  const btnRewind10 = document.getElementById('btn-dvr-rewind-10');
  const btnForward10 = document.getElementById('btn-dvr-forward-10');
  const btnJumpLive = document.getElementById('btn-dvr-jump-live');
  const liveBadge = document.getElementById('dvr-live-badge');
  const slider = document.getElementById('dvr-scrub-slider');
  const offsetText = document.getElementById('dvr-current-offset-text');
  const speedBtn = document.getElementById('dvr-speed-btn');
  const speedMenu = document.querySelector('.dvr-speed-menu');

  btnPlayPause?.addEventListener('click', () => {
    skyViewer?.togglePlayPause();
  });

  btnRewind30?.addEventListener('click', () => {
    skyViewer?.stepRelative(-30);
  });

  btnRewind10?.addEventListener('click', () => {
    skyViewer?.stepRelative(-10);
  });

  btnForward10?.addEventListener('click', () => {
    skyViewer?.stepRelative(10);
  });

  btnJumpLive?.addEventListener('click', () => {
    skyViewer?.jumpToLive();
  });

  liveBadge?.addEventListener('click', () => {
    skyViewer?.jumpToLive();
  });

  slider?.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (offsetText) {
      if (val >= -0.5) {
        offsetText.textContent = 'LIVE';
        offsetText.style.color = 'var(--accent-emerald)';
      } else {
        const absSec = Math.abs(Math.round(val));
        const m = Math.floor(absSec / 60);
        const s = absSec % 60;
        offsetText.textContent = `-${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        offsetText.style.color = 'var(--accent-amber)';
      }
    }
    skyViewer?.seekToOffset(val, false);
  });

  slider?.addEventListener('change', (e) => {
    const val = parseFloat(e.target.value);
    skyViewer?.seekToOffset(val, true);
  });

  speedBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    speedMenu?.classList.toggle('show');
  });

  document.querySelectorAll('.dvr-speed-menu button').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const speed = parseFloat(e.target.dataset.speed);
      skyViewer?.setPlaybackRate(speed);
      document.querySelectorAll('.dvr-speed-menu button').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      speedMenu?.classList.remove('show');
    });
  });

  window.addEventListener('click', () => {
    speedMenu?.classList.remove('show');
  });
}



// Mode Switcher (Feed vs Long-Exposure / Timelapse vs Test Preview)
function initModeSwitcher() {
  const btnFeed = document.getElementById('btn-mode-feed');
  const btnTimelapse = document.getElementById('btn-mode-timelapse');
  const btnTesting = document.getElementById('btn-mode-testing');
  const badge = document.getElementById('live-mode-badge');

  const setModeUI = (mode) => {
    if (appConfig) {
      appConfig.mode = mode;
    }
    btnFeed?.classList.remove('active');
    btnTimelapse?.classList.remove('active');
    btnTesting?.classList.remove('active');

    if (mode === 'feed') {
      btnFeed?.classList.add('active');
      if (badge) {
        badge.textContent = 'FEED MODE (30 FPS)';
        badge.style.color = 'var(--text-main)';
      }
      skyViewer.pollInterval = 1000;
    } else if (mode === 'live_testing') {
      btnTesting?.classList.add('active');
      if (badge) {
        badge.textContent = 'TEST PREVIEW (RECORDING PAUSED)';
        badge.style.color = 'var(--accent-warning)';
      }
      skyViewer.pollInterval = 1000;
    } else {
      btnTimelapse?.classList.add('active');
      if (badge) {
        badge.textContent = 'TIMELAPSE / LONG-EXPOSURE MODE';
        badge.style.color = 'var(--text-main)';
      }
      skyViewer.pollInterval = 5000;
    }

    const runningModeLabel = document.getElementById('label-current-running-mode');
    if (runningModeLabel) {
      if (mode === 'live_testing') {
        runningModeLabel.textContent = 'Test Preview (No disk writes)';
        runningModeLabel.style.color = 'var(--accent-success)';
      } else if (mode === 'feed') {
        runningModeLabel.textContent = 'Live Feed (Recording)';
        runningModeLabel.style.color = 'var(--accent-primary)';
      } else if (mode === 'long_exposure') {
        runningModeLabel.textContent = 'Long Exposure / Timelapse';
        runningModeLabel.style.color = 'var(--accent-amber)';
      }
    }
  };

  window.syncModeUI = setModeUI;
  if (appConfig) setModeUI(appConfig.mode);

  btnFeed?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'feed' })
      });
      if (res.ok) {
        setModeUI('feed');
        showToast('Switched to Feed Mode (Live Video & Tracking)', 'info');
      }
    } catch (e) {
      showToast('Failed to switch mode', 'error');
    }
  });

  btnTimelapse?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'long_exposure' })
      });
      if (res.ok) {
        setModeUI('long_exposure');
        showToast('Switched to Timelapse / Long-Exposure Mode', 'info');
      }
    } catch (e) {
      showToast('Failed to switch mode', 'error');
    }
  });

  btnTesting?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'live_testing' })
      });
      if (res.ok) {
        setModeUI('live_testing');
        showToast('Switched to Test Preview Mode: Live view active, recording PAUSED.', 'info');
      }
    } catch (e) {
      showToast('Failed to switch mode', 'error');
    }
  });
}

// Optical Tracking & Radar Poller
function startTrackingPoller() {
  let pollTimer = null;

  const scheduleNext = () => {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(pollTargets, 1000);
  };

  const pollTargets = async () => {
    if (!document.hidden) {
      try {
        const targetsRes = await fetch('/api/tracking/targets');
        if (targetsRes.ok) {
          const data = await targetsRes.json();
          skyViewer.targets = data.targets || [];
          if (data.canvas_width && data.canvas_height) {
            skyViewer.targetCanvasW = data.canvas_width;
            skyViewer.targetCanvasH = data.canvas_height;
          }
          skyViewer.render();
          updateTargetsList(data.targets || []);
          updateFeedHealth(data);

          let weatherData = data.weather;
          let sunData = data.sun;
          let metarData = data.metar;
          let visMode = data.sky_visibility_mode;

          if (!sunData) {
            const weatherRes = await fetch('/api/weather/sky_conditions');
            if (weatherRes.ok) {
              const w = await weatherRes.json();
              weatherData = w.weather;
              sunData = w.sun;
              metarData = w.metar;
              visMode = w.sky_visibility_mode;
            }
          }

          if (weatherData && sunData) {
            updateWeatherBanner(weatherData, sunData);
          }
          skyViewer.setWeatherConditions({
            sun: sunData,
            metar: metarData,
            weather: weatherData,
            sky_visibility_mode: visMode
          });
          updateMetarStatusCard(metarData);
        }
      } catch (e) {
        // Quiet fail during network reloads
      }
    }
    scheduleNext();
  };

  pollTargets();
}

function updateFeedHealth(data) {
  let el = document.getElementById('feed-health');
  if (!el) {
    const list = document.getElementById('sidebar-targets-list');
    if (!list || !list.parentElement) return;
    el = document.createElement('div');
    el.id = 'feed-health';
    el.style.cssText = 'font-size:0.7rem;color:var(--text-dim);padding:4px 8px;display:flex;gap:10px;flex-wrap:wrap;';
    list.parentElement.insertBefore(el, list);
  }
  const a = data.adsb_status || {};
  const s = data.satellite_status || {};
  const colors = { ok: '#22c55e', simulated: '#38bdf8', pending: '#facc15', stale: '#f59e0b', error: '#ef4444', disabled: '#64748b' };
  const adsbState = a.state || 'n/a';
  const satText = s.simulation ? 'simulated' : (s.tle_count ? `${s.tle_count} TLEs${s.tle_age_hours != null ? ` (${s.tle_age_hours}h old)` : ''}` : (s.refreshing ? 'loading TLEs…' : 'no TLE data'));
  const tip = a.last_error ? ` title="${escapeHtml(a.last_error)}"` : '';
  el.innerHTML = `<span${tip}>ADS-B: <b style="color:${colors[adsbState] || '#94a3b8'}">${escapeHtml(adsbState)}</b>${a.provider ? ` · ${escapeHtml(a.provider)}` : ''}</span>` +
    `<span>Satellites: <b>${escapeHtml(satText)}</b></span>` +
    (data.global_motion ? '<span style="color:#f59e0b">Global motion ignored</span>' : '');
}

function updateTargetsList(targets) {
  window.lastTargets = targets;
  const container = document.getElementById('sidebar-targets-list');
  const countBadge = document.getElementById('badge-target-count');
  const weathTargets = document.getElementById('weath-targets');

  if (countBadge) countBadge.textContent = targets.length;
  if (weathTargets) weathTargets.textContent = `${targets.length} targets`;
  if (!container) return;

  if (targets.length === 0) {
    container.innerHTML = '<div style="color:var(--text-dim);padding:8px;font-size:0.75rem;">No active targets in field of view.</div>';
    return;
  }

  container.innerHTML = '';
  targets.forEach(t => {
    const row = document.createElement('div');
    row.className = `target-item cat-${t.category}`;

    let icon = '🟡';
    if (t.category === 'airplane') icon = '✈';
    else if (t.category === 'satellite') icon = '🛰';
    else if (t.category === 'unidentified') icon = '⚠';
    else if (t.category === 'vision_ai') icon = '👁';

    let extraInfo = `${t.altitude_deg.toFixed(1)}° Alt, ${t.azimuth_deg.toFixed(1)}° Az`;
    if (t.telemetry && t.telemetry.altitude_ft != null) {
      extraInfo += ` | ${formatAltitude(null, t.telemetry.altitude_ft)}`;
    }
    if (t.speed_kts) {
      extraInfo += ` | ${formatSpeed(t.speed_kts)}`;
    }
    const rangeMi = t.range_miles ?? t.telemetry?.range_miles;
    const rangeKm = t.range_km ?? t.telemetry?.range_km;
    if (rangeMi != null || rangeKm != null) {
      const rangeDist = (currentUnitSystem === 'us' && rangeMi != null)
        ? `${rangeMi.toFixed(1)} mi`
        : formatRange(rangeKm != null ? rangeKm : (rangeMi * 1.60934));
      extraInfo += ` | Dist: ${rangeDist}`;
    }
    if (t.speed_deg_s > 0) {
      extraInfo += ` | ${t.speed_deg_s}°/s`;
    }

    // Visual Range Status Badge
    let visibilityBadge = '';
    if (t.visibility_status) {
      const visStatus = String(t.visibility_status);
      if (t.visible === false || visStatus.startsWith('obscured')) {
        const reason = t.visibility_reason ? ` title="${escapeHtml(t.visibility_reason)}"` : '';
        visibilityBadge = `<span class="badge-pill" style="background:rgba(239,68,68,0.15);color:#f87171;border:1px solid rgba(239,68,68,0.3);font-size:0.65rem;"${reason}>☁ Obscured</span>`;
      } else if (visStatus === 'visible' || visStatus === 'visual_range') {
        visibilityBadge = `<span class="badge-pill" style="background:rgba(34,197,94,0.15);color:#4ade80;border:1px solid rgba(34,197,94,0.3);font-size:0.65rem;">🟢 In Visual Range</span>`;
      }
    }

    row.innerHTML = `
      <div style="flex:1;">
        <div style="display:flex;align-items:center;gap:6px;font-weight:600;">
          <span>${icon} ${escapeHtml(t.label)}</span>
          ${visibilityBadge}
        </div>
        <div class="target-meta-sub">${escapeHtml(extraInfo)}</div>
      </div>
      <span class="badge-pill" style="background:${escapeHtml(t.color)};color:#000;">${escapeHtml(String(t.category || '').toUpperCase())}</span>
    `;
    container.appendChild(row);
  });
}

function updateWeatherBanner(weather, sun) {
  if (!weather || !sun) return;
  const condEl = document.getElementById('weath-condition');
  const cloudEl = document.getElementById('weath-clouds');
  const sunEl = document.getElementById('weath-sun-alt');
  const clarityEl = document.getElementById('weath-clarity');

  if (condEl) condEl.textContent = weather.condition || 'Analyzing...';
  if (cloudEl) cloudEl.textContent = `${weather.cloud_cover_percent}% (${weather.cloud_cover_octas})`;
  if (sunEl) {
    const stateStr = sun.sky_state ? sun.sky_state.replace('_', ' ').toUpperCase() : '';
    sunEl.textContent = `${sun.altitude_deg}° (${stateStr})`;
  }
  if (clarityEl) clarityEl.textContent = `${weather.clarity_score}%`;
}

// Gallery loader
async function loadGallery() {
  try {
    const [galleryRes, uapRes] = await Promise.all([
      fetch('/api/gallery'),
      fetch('/api/events/unidentified')
    ]);

    if (galleryRes.ok) {
      const data = await galleryRes.json();
      document.getElementById('count-snapshots').textContent = data.snapshots.length;
      document.getElementById('count-timelapses').textContent = data.timelapses.length;
      document.getElementById('count-keograms').textContent = data.keograms.length;
      document.getElementById('count-startrails').textContent = data.startrails.length;

      const renderGrid = (containerId, items, isVideo = false) => {
        const c = document.getElementById(containerId);
        if (!c) return;
        if (items.length === 0) {
          c.innerHTML = '<div style="color:var(--text-dim);padding:20px;">No files generated yet.</div>';
          return;
        }
        c.innerHTML = '';
        items.forEach(item => {
          const card = document.createElement('div');
          card.className = 'gallery-card';
          const safeUrl = escapeHtml(item.url);
          const safeName = escapeHtml(item.name);
          if (isVideo) {
            card.innerHTML = `
              <video src="${safeUrl}" controls class="gallery-thumb"></video>
              <div class="gallery-card-body">
                <div class="gallery-filename">${safeName}</div>
                <a href="${safeUrl}" download class="badge-link">Download MP4</a>
              </div>
            `;
          } else {
            card.innerHTML = `
              <a href="${safeUrl}" target="_blank" rel="noopener noreferrer">
                <img src="${safeUrl}" class="gallery-thumb" alt="${safeName}" loading="lazy">
              </a>
              <div class="gallery-card-body">
                <div class="gallery-filename">${safeName}</div>
                <a href="${safeUrl}" download class="badge-link">Download Image</a>
              </div>
            `;
          }
          c.appendChild(card);
        });
      };

      renderGrid('gallery-grid-snapshots', data.snapshots);
      renderGrid('gallery-grid-timelapses', data.timelapses, true);
      renderGrid('gallery-grid-keograms', data.keograms);
      renderGrid('gallery-grid-startrails', data.startrails);
    }

    if (uapRes.ok) {
      const uapData = await uapRes.json();
      const countEl = document.getElementById('count-unidentified');
      if (countEl) countEl.textContent = uapData.count;

      const uapContainer = document.getElementById('gallery-grid-unidentified');
      if (uapContainer) {
        if (uapData.events.length === 0) {
          uapContainer.innerHTML = '<div style="color:var(--text-dim);padding:20px;">No anomalous or unidentified aerial events recorded.</div>';
        } else {
          uapContainer.innerHTML = '';
          uapData.events.forEach(ev => {
            const row = document.createElement('div');
            row.className = 'uap-event-card';
            row.innerHTML = `
              <div>
                <div class="uap-event-title">⚠ UNIDENTIFIED AERIAL TARGET #${escapeHtml(ev.track_id)}</div>
                <div class="uap-event-meta">
                  Timestamp: ${escapeHtml(ev.timestamp)} | Point: (${escapeHtml(ev.pixel_x)}, ${escapeHtml(ev.pixel_y)})<br>
                  Pointing: ${escapeHtml(ev.altitude_deg)}° Alt, ${escapeHtml(ev.azimuth_deg)}° Az | Angular Speed: ${escapeHtml(ev.angular_speed_deg_s)}°/sec
                </div>
              </div>
              <span class="badge-pill" style="background:var(--accent-danger);color:#fff;">UNIDENTIFIED</span>
            `;
            uapContainer.appendChild(row);
          });
        }
      }
    }
  } catch (e) {
    showToast('Failed to load gallery', 'error');
  }
}


// Settings form
function populateSettingsForm() {
  if (!appConfig) return;

  // Startup operating mode
  const startupSelect = document.getElementById('set-startup-mode');
  if (startupSelect) {
    startupSelect.value = appConfig.startup_mode || 'live_testing';
  }
  const autoRecordCheckbox = document.getElementById('set-auto-record-startup');
  if (autoRecordCheckbox) {
    autoRecordCheckbox.checked = !!appConfig.auto_record_on_startup;
  }

  // Aviation Weather (METAR)
  const metarIcaoInput = document.getElementById('set-metar-icao');
  if (metarIcaoInput) {
    metarIcaoInput.value = appConfig.observer?.metar_airport_code || '';
  }
  const skyVisSelect = document.getElementById('set-sky-visibility-mode');
  if (skyVisSelect) {
    skyVisSelect.value = appConfig.observer?.sky_visibility_mode || 'adaptive';
  }

  const runningModeLabel = document.getElementById('label-current-running-mode');
  if (runningModeLabel) {
    const cur = appConfig.mode || 'live_testing';
    if (cur === 'live_testing') {
      runningModeLabel.textContent = 'Test Preview (No disk writes)';
      runningModeLabel.style.color = 'var(--accent-success)';
    } else if (cur === 'feed') {
      runningModeLabel.textContent = 'Live Feed (Recording)';
      runningModeLabel.style.color = 'var(--accent-primary)';
    } else if (cur === 'long_exposure') {
      runningModeLabel.textContent = 'Long Exposure / Timelapse';
      runningModeLabel.style.color = 'var(--accent-amber)';
    }
  }

  document.getElementById('set-lat').value = appConfig.observer.latitude;
  document.getElementById('set-lon').value = appConfig.observer.longitude;
  const elevInput = document.getElementById('set-elevation');
  if (elevInput) {
    elevInput.value = currentUnitSystem === 'us' ? Math.round(appConfig.observer.elevation_m * 3.28084) : Math.round(appConfig.observer.elevation_m);
  }
  document.getElementById('set-tz').value = appConfig.observer.timezone_str;
  const unitSelect = document.getElementById('set-unit-system');
  if (unitSelect) unitSelect.value = currentUnitSystem;

  document.getElementById('set-projection').value = appConfig.stitching.projection;
  document.getElementById('set-canvas-size').value = appConfig.stitching.canvas_size;
  document.getElementById('set-feather').value = appConfig.stitching.feather_pixels;
  document.getElementById('set-horizon-clip').value = appConfig.stitching.horizon_mask_radius;

  document.getElementById('set-capture-interval').value = appConfig.pipeline.capture_interval_sec;
  document.getElementById('set-snapshot-res').value = appConfig.pipeline.snapshot_resolution || 'original';
  document.getElementById('set-snapshot-quality').value = appConfig.pipeline.snapshot_jpeg_quality || 85;
  document.getElementById('set-timelapse-res').value = appConfig.pipeline.timelapse_resolution || 'original';
  document.getElementById('set-timelapse-fps').value = appConfig.pipeline.timelapse_fps;
  document.getElementById('set-startrails-thresh').value = appConfig.pipeline.startrails_threshold;

  if (appConfig.storage) {
    document.getElementById('set-storage-remote-path').value = appConfig.storage.remote_path || '';
    document.getElementById('set-storage-retention').value = appConfig.storage.retention_days ?? 30;
    document.getElementById('set-storage-sync-interval').value = appConfig.storage.sync_interval_minutes ?? 60;
    document.getElementById('set-storage-enabled').checked = !!appConfig.storage.enabled;
    document.getElementById('set-storage-delete-local').checked = !!appConfig.storage.delete_local_after_sync;
  }

  if (appConfig.adsb) {
    document.getElementById('set-adsb-url').value = appConfig.adsb.url || '';
    const rangeInput = document.getElementById('set-adsb-max-range');
    const rangeKm = appConfig.adsb.max_range_km ?? 250;
    rangeInput.value = Math.round(currentUnitSystem === 'us' ? rangeKm * 0.621371 : rangeKm);
    rangeInput.dataset.unit = currentUnitSystem;
    document.getElementById('set-adsb-provider').value = appConfig.adsb.provider || 'local';
    document.getElementById('set-adsb-simulation').checked = !!appConfig.adsb.use_simulation;
    document.getElementById('set-adsb-enabled').checked = !!appConfig.adsb.enabled;
  }

  if (appConfig.stitching) {
    document.getElementById('set-overlay-timestamp').checked = appConfig.stitching.overlay_timestamp !== false;
    document.getElementById('set-time-format').value = appConfig.stitching.time_format || 'zulu';
    document.getElementById('set-ntp-enabled').checked = appConfig.stitching.ntp_enabled !== false;
    document.getElementById('set-ntp-server').value = appConfig.stitching.ntp_server || 'pool.ntp.org';
    
    // Sync toolbar button state
    const fmt = appConfig.stitching.time_format || 'zulu';
    const btnZulu = document.getElementById('btn-time-zulu');
    const btnLocal = document.getElementById('btn-time-local');
    if (btnZulu && btnLocal) {
      if (fmt === 'zulu') {
        btnZulu.classList.add('active');
        btnLocal.classList.remove('active');
      } else {
        btnLocal.classList.add('active');
        btnZulu.classList.remove('active');
      }
    }
    const cbToolbar = document.getElementById('toggle-timestamp');
    if (cbToolbar) cbToolbar.checked = appConfig.stitching.overlay_timestamp !== false;
  }

  const autoCalib = appConfig.plugins?.auto_calibration || appConfig.ai_plugins?.auto_calibration;
  if (autoCalib) {
    document.getElementById('set-autocalib-enabled').checked = !!autoCalib.enabled;
    document.getElementById('set-autocalib-interval').value = autoCalib.check_interval_minutes ?? 60;
    document.getElementById('set-autocalib-require-night').checked = autoCalib.require_night !== false;
    document.getElementById('set-autocalib-min-stars').value = autoCalib.min_star_matches ?? 3;
    document.getElementById('set-autocalib-max-rms').value = autoCalib.max_rms_error_px ?? 8.0;
  }

  const aiMask = appConfig.plugins?.vision_masking || appConfig.ai_plugins?.vision_masking;
  if (aiMask) {
    const elEnabled = document.getElementById('set-ai-mask-enabled');
    if (elEnabled) elEnabled.checked = aiMask.enabled !== false;
    const elProvider = document.getElementById('set-ai-mask-provider');
    if (elProvider) elProvider.value = aiMask.provider || 'ollama';
    const elUrl = document.getElementById('set-ai-mask-url');
    if (elUrl) elUrl.value = aiMask.api_url || 'http://localhost:11434';
    const elModel = document.getElementById('set-ai-mask-model');
    if (elModel) elModel.value = aiMask.model || 'llama3.2-vision';
    const elKey = document.getElementById('set-ai-mask-key');
    if (elKey) elKey.value = aiMask.api_key || '';
  }

  fetchStorageStatus();
  fetchADSBStatus();
  fetchNTPStatus();
  fetchAutoCalibStatus();
  fetchAIVisionStatus();
}

async function fetchAutoCalibStatus() {
  const badge = document.getElementById('autocalib-status-badge');
  const details = document.getElementById('autocalib-status-details');
  if (!badge) return;

  try {
    const res = await fetch('/api/calibration/auto_status');
    if (res.ok) {
      const data = await res.json();
      if (data.enabled) {
        badge.textContent = `Auto-Calibration Active (Every ${data.check_interval_minutes}m)`;
        badge.style.color = 'var(--accent-success)';
        badge.style.borderColor = 'var(--accent-success)';
      } else {
        badge.textContent = 'Auto-Calibration Disabled';
        badge.style.color = 'var(--text-dim)';
        badge.style.borderColor = 'var(--border-color)';
      }

      if (details) {
        let msg = `Status: <strong>${escapeHtml(data.status)}</strong> | Last Check: ${escapeHtml(data.last_run ? new Date(data.last_run).toLocaleString() : 'Never')}`;
        if (data.message) msg += `<br><span style="color:var(--text-secondary);">${escapeHtml(data.message)}</span>`;
        details.innerHTML = msg;
      }
    }
  } catch (_) {
    badge.textContent = 'Auto-Calibrator Offline';
    badge.style.color = 'var(--text-dim)';
  }
}

async function fetchNTPStatus() {
  const badge = document.getElementById('ntp-status-badge');
  const details = document.getElementById('ntp-status-details');
  if (!badge) return;

  try {
    const res = await fetch('/api/time/ntp');
    if (res.ok) {
      const data = await res.json();
      if (data.synced) {
        badge.textContent = `NTP Synced (Offset: ${data.offset_ms}ms)`;
        badge.style.color = 'var(--accent-success)';
        badge.style.borderColor = 'var(--accent-success)';
        if (details) {
          details.innerHTML = `Active NTP Server: <code>${escapeHtml(data.server)}</code> | Clock Offset: <strong>${escapeHtml(data.offset_ms)} ms</strong> | Zulu: ${escapeHtml(data.zulu_time)} | Local: ${escapeHtml(data.local_time)}`;
        }
      } else {
        badge.textContent = data.error ? 'NTP Error / Unsynced' : 'NTP Not Synchronized';
        badge.style.color = 'var(--accent-warning)';
        badge.style.borderColor = 'var(--accent-warning)';
        if (details) {
          details.textContent = data.error ? `Sync error: ${data.error}. Using local system clock.` : 'Using local system clock.';
        }
      }
    }
  } catch (_) {
    badge.textContent = 'NTP Service Offline';
    badge.style.color = 'var(--text-dim)';
  }
}


async function fetchADSBStatus() {
  const badge = document.getElementById('adsb-status-badge');
  if (!badge) return;
  if (appConfig?.adsb?.use_simulation) {
    badge.textContent = 'Simulated Traffic Active';
    badge.style.color = 'var(--accent-info)';
    badge.style.borderColor = 'var(--accent-info)';
    return;
  }

  try {
    const res = await fetch('/api/tracking/adsb/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: appConfig?.adsb?.url || '' })
    });
    const data = await res.json();
    if (data.reachable) {
      badge.textContent = `Live Feed Online (${data.aircraft_count} flights)`;
      badge.style.color = 'var(--accent-success)';
      badge.style.borderColor = 'var(--accent-success)';
    } else {
      badge.textContent = 'Receiver Disconnected';
      badge.style.color = 'var(--accent-danger)';
      badge.style.borderColor = 'var(--accent-danger)';
    }
  } catch (_) {
    badge.textContent = 'SDR Offline';
    badge.style.color = 'var(--text-dim)';
  }
}

async function fetchStorageStatus() {
  const badge = document.getElementById('storage-status-badge');
  if (!badge) return;
  try {
    const res = await fetch('/api/storage/status');
    if (res.ok) {
      const data = await res.json();
      if (data.remote_accessible) {
        badge.textContent = `Online: ${data.remote_info?.free_gb || '?'} GB free`;
        badge.style.color = 'var(--accent-success)';
        badge.style.borderColor = 'var(--accent-success)';
      } else if (appConfig?.storage?.remote_path) {
        badge.textContent = 'Remote Share Unreachable';
        badge.style.color = 'var(--accent-danger)';
        badge.style.borderColor = 'var(--accent-danger)';
      } else {
        badge.textContent = 'Remote Backup Disabled';
        badge.style.color = 'var(--text-dim)';
        badge.style.borderColor = 'var(--border-color)';
      }
    }
  } catch (_) {}
}

function initSettingsEvents() {
  document.getElementById('btn-test-remote-storage')?.addEventListener('click', async () => {
    const remotePath = document.getElementById('set-storage-remote-path').value.trim();
    if (!remotePath) {
      showToast('Please enter a remote share directory path first', 'error');
      return;
    }
    const statusEl = document.getElementById('storage-action-status');
    if (statusEl) statusEl.textContent = 'Testing connection...';

    try {
      const res = await fetch('/api/storage/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remote_path: remotePath })
      });
      const data = await res.json();
      if (data.accessible && data.writable) {
        showToast(`Remote path accessible! Free space: ${data.free_gb} GB`, 'success');
        if (statusEl) statusEl.textContent = `Accessible (${data.free_gb} GB free)`;
      } else {
        showToast(`Remote error: ${data.error || 'Path inaccessible'}`, 'error');
        if (statusEl) statusEl.textContent = `Inaccessible: ${data.error}`;
      }
      fetchStorageStatus();
    } catch (e) {
      showToast('Network error testing storage', 'error');
    }
  });

  document.getElementById('btn-manual-sync-now')?.addEventListener('click', async () => {
    const statusEl = document.getElementById('storage-action-status');
    if (statusEl) statusEl.textContent = 'Syncing files to remote storage...';
    try {
      const res = await fetch('/api/storage/sync', { method: 'POST' });
      const data = await res.json();
      if (data.status === 'success') {
        showToast(data.message, 'success');
        if (statusEl) statusEl.textContent = `Synced: ${data.copied_files} copied.`;
      } else {
        showToast(data.message || 'Sync failed', 'error');
        if (statusEl) statusEl.textContent = `Sync error: ${data.message}`;
      }
      fetchStorageStatus();
    } catch (e) {
      showToast('Error triggering sync', 'error');
    }
  });

  document.getElementById('btn-manual-prune-now')?.addEventListener('click', async () => {
    const statusEl = document.getElementById('storage-action-status');
    if (statusEl) statusEl.textContent = 'Pruning expired files...';
    try {
      const res = await fetch('/api/storage/prune', { method: 'POST' });
      const data = await res.json();
      showToast(`Retention enforced. Pruned ${data.pruned_files} files older than retention policy.`, 'info');
      if (statusEl) statusEl.textContent = `Pruned ${data.pruned_files} files.`;
      await loadGallery();
    } catch (e) {
      showToast('Error pruning files', 'error');
    }
  });

  document.getElementById('btn-save-all-settings')?.addEventListener('click', async () => {
    if (!appConfig) return;

    // Merge form edits onto the latest server config so background auto-calibration,
    // camera changes/flips, and operating mode switches are not overwritten.
    try {
      const freshRes = await fetch('/api/config');
      if (freshRes.ok) {
        appConfig = await freshRes.json();
      }
    } catch (_) {}

    // Save startup operating mode & auto-record setting
    const startupSelect = document.getElementById('set-startup-mode');
    if (startupSelect) {
      appConfig.startup_mode = startupSelect.value;
    }
    const autoRecEl = document.getElementById('set-auto-record-startup');
    if (autoRecEl) {
      appConfig.auto_record_on_startup = autoRecEl.checked;
    }

    if (!appConfig.observer) appConfig.observer = {};
    const icaoInput = document.getElementById('set-metar-icao');
    if (icaoInput) {
      appConfig.observer.metar_airport_code = icaoInput.value.trim().toUpperCase();
    }
    const skyVisEl = document.getElementById('set-sky-visibility-mode');
    if (skyVisEl) {
      appConfig.observer.sky_visibility_mode = skyVisEl.value;
      if (skyViewer) {
        skyViewer.skyVisibilityMode = skyVisEl.value;
      }
    }

    appConfig.observer.latitude = parseFloat(document.getElementById('set-lat').value);
    appConfig.observer.longitude = parseFloat(document.getElementById('set-lon').value);
    const elevVal = parseFloat(document.getElementById('set-elevation').value);
    appConfig.observer.elevation_m = currentUnitSystem === 'us' ? elevVal / 3.28084 : elevVal;
    appConfig.observer.timezone_str = document.getElementById('set-tz').value;

    appConfig.stitching.projection = document.getElementById('set-projection').value;
    appConfig.stitching.canvas_size = parseInt(document.getElementById('set-canvas-size').value);
    appConfig.stitching.feather_pixels = parseInt(document.getElementById('set-feather').value);
    appConfig.stitching.horizon_mask_radius = parseFloat(document.getElementById('set-horizon-clip').value);

    appConfig.pipeline.capture_interval_sec = parseFloat(document.getElementById('set-capture-interval').value);
    appConfig.pipeline.snapshot_resolution = document.getElementById('set-snapshot-res').value;
    appConfig.pipeline.snapshot_jpeg_quality = parseInt(document.getElementById('set-snapshot-quality').value);
    appConfig.pipeline.timelapse_resolution = document.getElementById('set-timelapse-res').value;
    appConfig.pipeline.timelapse_fps = parseInt(document.getElementById('set-timelapse-fps').value);
    appConfig.pipeline.startrails_threshold = parseFloat(document.getElementById('set-startrails-thresh').value);

    if (!appConfig.storage) appConfig.storage = {};
    appConfig.storage.remote_path = document.getElementById('set-storage-remote-path').value.trim();
    appConfig.storage.retention_days = parseInt(document.getElementById('set-storage-retention').value) || 0;
    appConfig.storage.sync_interval_minutes = parseInt(document.getElementById('set-storage-sync-interval').value) || 60;
    appConfig.storage.enabled = document.getElementById('set-storage-enabled').checked;
    appConfig.storage.delete_local_after_sync = document.getElementById('set-storage-delete-local').checked;

    if (!appConfig.adsb) appConfig.adsb = {};
    appConfig.adsb.url = document.getElementById('set-adsb-url').value.trim();
    const rangeVal = parseFloat(document.getElementById('set-adsb-max-range').value) || (currentUnitSystem === 'us' ? 155 : 250);
    appConfig.adsb.max_range_km = currentUnitSystem === 'us' ? rangeVal / 0.621371 : rangeVal;
    appConfig.adsb.provider = document.getElementById('set-adsb-provider').value;
    appConfig.adsb.use_simulation = document.getElementById('set-adsb-simulation').checked;
    appConfig.adsb.enabled = document.getElementById('set-adsb-enabled').checked;

    if (!appConfig.stitching) appConfig.stitching = {};
    appConfig.stitching.overlay_timestamp = document.getElementById('set-overlay-timestamp').checked;
    appConfig.stitching.time_format = document.getElementById('set-time-format').value;
    appConfig.stitching.ntp_enabled = document.getElementById('set-ntp-enabled').checked;
    appConfig.stitching.ntp_server = document.getElementById('set-ntp-server').value.trim() || 'pool.ntp.org';

    if (!appConfig.plugins) appConfig.plugins = {};
    if (!appConfig.plugins.auto_calibration) appConfig.plugins.auto_calibration = {};
    appConfig.plugins.auto_calibration.enabled = document.getElementById('set-autocalib-enabled').checked;
    appConfig.plugins.auto_calibration.check_interval_minutes = parseInt(document.getElementById('set-autocalib-interval').value) || 60;
    appConfig.plugins.auto_calibration.require_night = document.getElementById('set-autocalib-require-night').checked;
    appConfig.plugins.auto_calibration.min_star_matches = parseInt(document.getElementById('set-autocalib-min-stars').value) || 3;
    appConfig.plugins.auto_calibration.max_rms_error_px = parseFloat(document.getElementById('set-autocalib-max-rms').value) || 8.0;

    if (!appConfig.plugins.vision_masking) appConfig.plugins.vision_masking = {};
    appConfig.plugins.vision_masking.enabled = document.getElementById('set-ai-mask-enabled')?.checked ?? true;
    appConfig.plugins.vision_masking.provider = document.getElementById('set-ai-mask-provider')?.value || 'ollama';
    appConfig.plugins.vision_masking.api_url = document.getElementById('set-ai-mask-url')?.value.trim() || 'http://localhost:11434';
    appConfig.plugins.vision_masking.model = document.getElementById('set-ai-mask-model')?.value.trim() || 'llama3.2-vision';
    appConfig.plugins.vision_masking.api_key = document.getElementById('set-ai-mask-key')?.value.trim() || null;

    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(appConfig)
      });
      if (res.ok) {
        showToast('Settings saved successfully', 'success');
        skyViewer.render();
        updateTelemetry();
        fetchStorageStatus();
        fetchADSBStatus();
        fetchNTPStatus();
        fetchAutoCalibStatus();
        fetchAIVisionStatus();
      } else {
        let msg = `Failed to save settings (HTTP ${res.status})`;
        try {
          const err = await res.json();
          if (typeof err.detail === 'string') msg = err.detail;
        } catch (_) {}
        showToast(msg, 'error');
      }
    } catch (e) {
      showToast('Failed to save settings', 'error');
    }
  });

  document.getElementById('btn-trigger-autocalib-now')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-trigger-autocalib-now');
    const origText = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Solving Cameras...';
    }
    showToast('Executing full sky plate solving across active cameras...', 'info');

    try {
      const res = await fetch('/api/calibration/auto_solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apply_to_camera: true, force: true })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`✓ ${data.message}`, 'success');
        await loadCameras();
        skyViewer.render();
      } else {
        showToast(data.message || 'Auto-calibration failed', 'error');
      }
      fetchAutoCalibStatus();
    } catch (e) {
      showToast(`Error running auto-calibration: ${e.message}`, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  });

  document.getElementById('btn-sync-ntp-now')?.addEventListener('click', async () => {
    const srv = document.getElementById('set-ntp-server').value.trim() || 'pool.ntp.org';
    const badge = document.getElementById('ntp-status-badge');
    if (badge) badge.textContent = 'Syncing NTP...';

    try {
      const res = await fetch('/api/time/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: srv })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Synchronized with NTP server ${srv}! Offset: ${data.status.offset_ms}ms`, 'success');
      } else {
        showToast(`NTP sync failed: ${data.status.error || 'Server unreachable'}`, 'error');
      }
      fetchNTPStatus();
      skyViewer.fetchFrame();
    } catch (e) {
      showToast('Network error triggering NTP sync', 'error');
    }
  });

  document.getElementById('btn-test-adsb-conn')?.addEventListener('click', async () => {
    const url = document.getElementById('set-adsb-url').value.trim();
    const resultEl = document.getElementById('adsb-test-result');
    if (resultEl) resultEl.textContent = 'Testing connection to ADS-B receiver...';

    try {
      const res = await fetch('/api/tracking/adsb/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url })
      });
      const data = await res.json();
      if (data.reachable) {
        showToast(`Connected to ADS-B receiver! ${data.aircraft_count} active flights.`, 'success');
        if (resultEl) resultEl.innerHTML = `<span style="color:var(--accent-success);">Connected to ${escapeHtml(data.url_tested)} (${escapeHtml(data.aircraft_count)} aircraft tracked). Version: ${escapeHtml(data.version)}</span>`;
      } else {
        showToast(`ADS-B error: ${data.error || 'Receiver unreachable'}`, 'error');
        if (resultEl) resultEl.innerHTML = `<span style="color:var(--accent-danger);">Failed to reach ${escapeHtml(data.url_tested)}: ${escapeHtml(data.error)}</span>`;
      }
      fetchADSBStatus();
    } catch (e) {
      showToast('Network error testing ADS-B connection', 'error');
    }
  });

  document.getElementById('btn-test-ai-connection')?.addEventListener('click', async () => {
    const provider = document.getElementById('set-ai-mask-provider')?.value || 'ollama';
    const apiUrl = document.getElementById('set-ai-mask-url')?.value.trim() || 'http://localhost:11434';
    const apiKey = document.getElementById('set-ai-mask-key')?.value.trim() || null;
    const resultEl = document.getElementById('ai-test-result');
    const badge = document.getElementById('ai-vision-status-badge');

    if (resultEl) resultEl.innerHTML = 'Testing connection to AI model server...';
    if (badge) badge.textContent = 'Testing...';

    try {
      const res = await fetch('/api/ai/test_connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: provider,
          api_url: apiUrl,
          api_key: apiKey
        })
      });
      const data = await res.json();
      if (data.reachable) {
        showToast(`AI Server connected! (${data.provider})`, 'success');
        if (badge) {
          badge.textContent = `Online: ${data.provider}`;
          badge.style.color = 'var(--accent-success)';
          badge.style.borderColor = 'var(--accent-success)';
        }
        if (resultEl) {
          let extra = '';
          if (data.models && data.models.length > 0) {
            extra = ` Available models: ${data.models.slice(0, 5).join(', ')}`;
          }
          resultEl.innerHTML = `<span style="color:var(--accent-success);">${escapeHtml(data.message || 'Connected successfully.')}${escapeHtml(extra)}</span>`;
        }
      } else {
        showToast(`AI Server error: ${data.error || 'Server unreachable'}`, 'error');
        if (badge) {
          badge.textContent = 'Offline / Unreachable';
          badge.style.color = 'var(--accent-danger)';
          badge.style.borderColor = 'var(--accent-danger)';
        }
        if (resultEl) {
          resultEl.innerHTML = `<span style="color:var(--accent-danger);">${escapeHtml(data.error || 'Failed to connect')}</span>`;
        }
      }
    } catch (e) {
      showToast(`Network error testing AI connection: ${e.message}`, 'error');
      if (resultEl) resultEl.innerHTML = `<span style="color:var(--accent-danger);">${escapeHtml(e.message)}</span>`;
    }
  });
}

async function fetchAIVisionStatus() {
  const badge = document.getElementById('ai-vision-status-badge');
  const resultEl = document.getElementById('ai-test-result');
  if (!badge) return;

  try {
    const res = await fetch('/api/ai/test_connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    if (res.ok) {
      const data = await res.json();
      if (data.reachable) {
        badge.textContent = `Online (${data.provider})`;
        badge.style.color = 'var(--accent-success)';
        badge.style.borderColor = 'var(--accent-success)';
        if (resultEl && !resultEl.textContent) {
          resultEl.innerHTML = `<span style="color:var(--text-secondary);">${escapeHtml(data.message || 'Ready')}</span>`;
        }
      } else {
        badge.textContent = 'Server Offline';
        badge.style.color = 'var(--text-dim)';
        badge.style.borderColor = 'var(--border-color)';
      }
    }
  } catch (_) {
    badge.textContent = 'Server Offline';
    badge.style.color = 'var(--text-dim)';
  }
}

// Add Camera Modal
function initModalEvents() {
  const dialog = document.getElementById('modal-add-camera');
  const errorBanner = document.getElementById('modal-cam-error');

  document.getElementById('btn-add-camera-dialog')?.addEventListener('click', () => {
    if (errorBanner) {
      errorBanner.style.display = 'none';
      errorBanner.textContent = '';
    }
    dialog?.showModal();
  });
  document.getElementById('btn-close-modal')?.addEventListener('click', () => dialog?.close());
  document.getElementById('btn-cancel-modal')?.addEventListener('click', () => dialog?.close());
  // Light-dismiss fallback for browsers without closedby="any" support
  dialog?.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      const clickedOutside = (
        e.clientX < rect.left || e.clientX > rect.right ||
        e.clientY < rect.top || e.clientY > rect.bottom
      );
      if (clickedOutside) dialog.close();
    }
  });

  document.getElementById('form-add-camera')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorBanner) {
      errorBanner.style.display = 'none';
      errorBanner.textContent = '';
    }

    const id = document.getElementById('new-cam-id').value.trim();
    const name = document.getElementById('new-cam-name').value.trim();
    const type = document.getElementById('new-cam-type').value;
    const url = document.getElementById('new-cam-url').value.trim();
    const az = parseFloat(document.getElementById('new-cam-az').value);
    const alt = parseFloat(document.getElementById('new-cam-alt').value);

    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Adding...';
    }

    const flipH = document.getElementById('new-cam-flip-h')?.checked ?? false;
    const flipV = document.getElementById('new-cam-flip-v')?.checked ?? false;

    const newCam = {
      id: id,
      name: name,
      source_type: type,
      url_or_path: url,
      enabled: true,
      extrinsics: { azimuth_deg: az, altitude_deg: alt, roll_deg: 0.0 },
      intrinsics: { lens_model: 'rectilinear', fov_deg: 85.0, fov_axis: 'horizontal', k1: 0.0 },
      polygon_mask: [],
      flip_horizontal: flipH,
      flip_vertical: flipV
    };

    try {
      const res = await fetch('/api/cameras', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCam)
      });
      if (res.ok) {
        showToast(`Camera '${name}' added!`, 'success');
        dialog?.close();
        e.target.reset();
        await loadCameras();
        skyViewer.render();
      } else {
        let msg = 'Failed to add camera';
        try {
          const err = await res.json();
          if (typeof err.detail === 'string') {
            msg = err.detail;
          } else if (Array.isArray(err.detail)) {
            msg = err.detail.map(d => `${d.loc?.slice(-1)[0] || 'field'}: ${d.msg}`).join(', ');
          }
        } catch (_) {}
        if (errorBanner) {
          errorBanner.textContent = `⚠️ ${msg}`;
          errorBanner.style.display = 'block';
        }
        showToast(msg, 'error');
      }
    } catch (err) {
      const errMsg = err.message || 'Network error adding camera';
      if (errorBanner) {
        errorBanner.textContent = `⚠️ ${errMsg}`;
        errorBanner.style.display = 'block';
      }
      showToast(errMsg, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Add Camera';
      }
    }
  });
}

// Geolocation Acquisition (Device GPS & Network IP)
function initGeolocationControls() {
  const btnGps = document.getElementById('btn-detect-gps');
  const btnNet = document.getElementById('btn-detect-network');
  const statusText = document.getElementById('location-status-text');
  const sourceBadge = document.getElementById('location-source-badge');

  const applyCoordinates = (lat, lon, elevationM = null, tz = null, source = 'Device GPS', accuracyM = null) => {
    document.getElementById('set-lat').value = lat.toFixed(5);
    document.getElementById('set-lon').value = lon.toFixed(5);

    if (elevationM != null && !isNaN(elevationM)) {
      if (currentUnitSystem === 'us') {
        document.getElementById('set-elevation').value = Math.round(elevationM * 3.28084);
      } else {
        document.getElementById('set-elevation').value = Math.round(elevationM);
      }
    }

    if (tz) {
      document.getElementById('set-tz').value = tz;
    } else {
      try {
        const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (detectedTz) document.getElementById('set-tz').value = detectedTz;
      } catch (_) {}
    }

    if (sourceBadge) {
      sourceBadge.textContent = source;
      sourceBadge.style.color = 'var(--accent-success)';
      sourceBadge.style.borderColor = 'var(--accent-success)';
    }

    let msg = `Acquired ${lat.toFixed(5)}°, ${lon.toFixed(5)}° via ${source}`;
    if (accuracyM != null) {
      msg += ` (±${Math.round(accuracyM)}m)`;
    }
    if (statusText) statusText.textContent = msg;
    showToast(msg, 'success');

    if (observerMap && observerMarker) {
      updateMapMarker(lat, lon, false);
    }
  };

  // Leaflet Interactive Map Picker
  let observerMap = null;
  let observerMarker = null;
  let streetLayer = null;
  let satLayer = null;

  const btnToggleMap = document.getElementById('btn-toggle-map-picker');
  const mapPanel = document.getElementById('map-picker-panel');
  const btnStreet = document.getElementById('btn-map-layer-street');
  const btnSat = document.getElementById('btn-map-layer-sat');
  const mapCoordsText = document.getElementById('map-pin-coords');

  const updateMapMarker = (lat, lon, zoomTo = false) => {
    if (!observerMap || typeof L === 'undefined') return;
    if (!observerMarker) {
      observerMarker = L.marker([lat, lon], { draggable: true }).addTo(observerMap);
      observerMarker.on('dragend', (e) => {
        const pos = e.target.getLatLng();
        applyCoordinates(pos.lat, pos.lng, null, null, 'Interactive Map Pin');
        updateMapCoordsText(pos.lat, pos.lng);
      });
    } else {
      observerMarker.setLatLng([lat, lon]);
    }

    if (zoomTo) {
      observerMap.setView([lat, lon], Math.max(16, observerMap.getZoom()));
    }
    updateMapCoordsText(lat, lon);
  };

  const updateMapCoordsText = (lat, lon) => {
    if (mapCoordsText) {
      const latStr = `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}`;
      const lonStr = `${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`;
      mapCoordsText.textContent = `Coordinates: ${latStr}, ${lonStr}`;
    }
  };

  const initObserverMap = () => {
    if (observerMap || typeof L === 'undefined') return;

    const lat = parseFloat(document.getElementById('set-lat').value) || appConfig?.observer?.latitude || 40.7128;
    const lon = parseFloat(document.getElementById('set-lon').value) || appConfig?.observer?.longitude || -74.0060;

    observerMap = L.map('observer-map').setView([lat, lon], 16);

    streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    });

    satLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: '&copy; Esri, Maxar'
    });

    streetLayer.addTo(observerMap);
    updateMapMarker(lat, lon);

    observerMap.on('click', (e) => {
      const { lat, lng } = e.latlng;
      updateMapMarker(lat, lng);
      applyCoordinates(lat, lng, null, null, 'Interactive Map Pin');
    });

    btnStreet?.addEventListener('click', () => {
      if (!observerMap) return;
      observerMap.removeLayer(satLayer);
      streetLayer.addTo(observerMap);
      btnStreet.classList.replace('btn-outline', 'btn-primary');
      btnSat?.classList.replace('btn-primary', 'btn-outline');
    });

    btnSat?.addEventListener('click', () => {
      if (!observerMap) return;
      observerMap.removeLayer(streetLayer);
      satLayer.addTo(observerMap);
      btnSat.classList.replace('btn-outline', 'btn-primary');
      btnStreet?.classList.replace('btn-primary', 'btn-outline');
    });
  };

  btnToggleMap?.addEventListener('click', () => {
    if (!mapPanel) return;
    const isOpen = mapPanel.style.display !== 'none';
    if (isOpen) {
      mapPanel.style.display = 'none';
      btnToggleMap.classList.remove('btn-secondary');
      btnToggleMap.classList.add('btn-outline');
    } else {
      mapPanel.style.display = 'block';
      btnToggleMap.classList.remove('btn-outline');
      btnToggleMap.classList.add('btn-secondary');
      if (!observerMap) {
        initObserverMap();
      } else {
        const curLat = parseFloat(document.getElementById('set-lat').value);
        const curLon = parseFloat(document.getElementById('set-lon').value);
        if (!isNaN(curLat) && !isNaN(curLon)) {
          updateMapMarker(curLat, curLon, true);
        }
      }
      setTimeout(() => {
        if (observerMap) observerMap.invalidateSize();
      }, 150);
    }
  });

  // Sync typed inputs with map pin
  ['set-lat', 'set-lon'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
      const curLat = parseFloat(document.getElementById('set-lat').value);
      const curLon = parseFloat(document.getElementById('set-lon').value);
      if (!isNaN(curLat) && !isNaN(curLon) && observerMap) {
        updateMapMarker(curLat, curLon, false);
      }
    });
  });

  btnGps?.addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      showToast('Geolocation is not supported by your browser.', 'error');
      return;
    }

    if (statusText) statusText.textContent = 'Acquiring high-accuracy device location...';
    btnGps.disabled = true;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        btnGps.disabled = false;
        const coords = position.coords;
        let elev = coords.altitude;
        applyCoordinates(coords.latitude, coords.longitude, elev, null, 'Device GPS', coords.accuracy);
      },
      (error) => {
        btnGps.disabled = false;
        let errDesc = 'Location access denied or unavailable.';
        if (error.code === error.PERMISSION_DENIED) {
          errDesc = 'Location permission denied. Check browser or OS settings, or use Network detection.';
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          errDesc = 'Position unavailable. Trying network IP detection fallback...';
          // Automatic network fallback
          detectNetworkLocation();
          return;
        } else if (error.code === error.TIMEOUT) {
          errDesc = 'Location request timed out. Trying network IP detection...';
          detectNetworkLocation();
          return;
        }
        if (statusText) statusText.textContent = errDesc;
        showToast(errDesc, 'error');
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  });

  const detectNetworkLocation = async () => {
    if (statusText) statusText.textContent = 'Querying network IP geolocation...';
    if (btnNet) btnNet.disabled = true;

    try {
      // Try reliable public IP geolocation services
      let res = await fetch('https://ipapi.co/json/').catch(() => null);
      if (!res || !res.ok) {
        res = await fetch('https://ipwho.is/').catch(() => null);
      }

      if (res && res.ok) {
        const data = await res.json();
        const lat = parseFloat(data.latitude || data.lat);
        const lon = parseFloat(data.longitude || data.lon);
        const tz = typeof data.timezone === 'string' ? data.timezone : (data.timezone?.id || null);
        const city = data.city ? `${data.city}, ${data.country_code || data.country}` : 'Network IP';

        if (!isNaN(lat) && !isNaN(lon)) {
          applyCoordinates(lat, lon, null, tz, `Network IP (${city})`, null);
          return;
        }
      }
      throw new Error('Could not resolve location from network IP.');
    } catch (e) {
      const msg = e.message || 'Network location detection failed.';
      if (statusText) statusText.textContent = msg;
      showToast(msg, 'error');
    } finally {
      if (btnNet) btnNet.disabled = false;
    }
  };

  btnNet?.addEventListener('click', detectNetworkLocation);
}

// Telemetry updater
function updateTelemetry() {
  if (!appConfig) return;
  const obs = appConfig.observer;
  const latStr = `${Math.abs(obs.latitude).toFixed(2)}° ${obs.latitude >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(obs.longitude).toFixed(2)}° ${obs.longitude >= 0 ? 'E' : 'W'}`;
  const elevFormatted = formatElevation(obs.elevation_m);
  document.getElementById('tel-observer').textContent = `${latStr}, ${lonStr} (${elevFormatted})`;

  // Local Sidereal Time from exact J2000 Julian Date
  const now = new Date();
  const jd = now.getTime() / 86400000 + 2440587.5;
  const gmst = (18.697374558 + 24.06570982441908 * (jd - 2451545.0)) % 24;
  const lstHours = ((gmst + obs.longitude / 15.0) % 24 + 24) % 24;

  const h = Math.floor(lstHours).toString().padStart(2, '0');
  const m = Math.floor((lstHours * 60) % 60).toString().padStart(2, '0');
  const s = Math.floor((lstHours * 3600) % 60).toString().padStart(2, '0');
  document.getElementById('tel-lst').textContent = `${h}:${m}:${s}`;
  document.getElementById('tel-cams').textContent = `${camerasList.length} cameras`;
  document.getElementById('tel-proj').textContent =
    appConfig.stitching.projection === 'zenithal_polar' ? 'Zenithal Polar Dome' : 'Equirectangular Panorama';
}

function updateMetarStatusCard(metar) {
  const badge = document.getElementById('metar-status-badge');
  const summary = document.getElementById('metar-summary-text');
  if (!metar || (!metar.station && !metar.icao)) {
    if (badge) {
      badge.textContent = 'No Station Configured';
      badge.style.color = 'var(--text-dim)';
      badge.style.borderColor = 'var(--border-color)';
    }
    if (summary) summary.textContent = 'No airport set. Enter a 4-letter ICAO code above.';
    return;
  }

  const stationCode = metar.icao || metar.station;
  const flightCat = metar.flight_category || metar.flt_cat || metar.fltCat || 'VFR';
  const cover = metar.cover || 'CLR';

  if (badge) {
    badge.textContent = `${stationCode} (${flightCat})`;
    if (flightCat === 'LIFR' || flightCat === 'IFR') {
      badge.style.color = '#ef4444';
      badge.style.borderColor = 'rgba(239,68,68,0.4)';
    } else if (flightCat === 'MVFR') {
      badge.style.color = '#f59e0b';
      badge.style.borderColor = 'rgba(245,158,11,0.4)';
    } else {
      badge.style.color = '#22c55e';
      badge.style.borderColor = 'rgba(34,197,94,0.4)';
    }
  }

  if (summary) {
    const vis = metar.visib_miles != null ? metar.visib_miles : metar.visibility_statute_miles;
    const visStr = vis != null ? `${vis} sm vis` : 'vis unk';
    const ceilStr = metar.ceiling_ft != null ? `Ceiling ${metar.ceiling_ft}ft` : 'No ceiling';
    const temp = metar.temp_c != null ? metar.temp_c : metar.temperature_c;
    const tempStr = temp != null ? `${temp}°C` : '';
    const raw = metar.raw_metar || metar.raw_observation ? `\nRAW: ${metar.raw_metar || metar.raw_observation}` : '';
    summary.innerText = `${stationCode} • ${cover} • ${ceilStr} • ${visStr} • ${tempStr}${raw}`;
  }
}

function initMetarTester() {
  const testBtn = document.getElementById('btn-test-metar');
  const icaoInput = document.getElementById('set-metar-icao');
  if (!testBtn || !icaoInput) return;

  testBtn.addEventListener('click', async () => {
    const icao = icaoInput.value.trim().toUpperCase();
    if (!icao) {
      showToast('Please enter an airport ICAO code (e.g. KORD, KJFK, KNHK)', 'error');
      return;
    }

    testBtn.disabled = true;
    testBtn.textContent = 'Fetching...';

    try {
      const res = await fetch(`/api/weather/metar?icao=${encodeURIComponent(icao)}`);
      const data = await res.json();
      if (!res.ok || data.status === 'not_found' || !data.metar) {
        throw new Error(data.detail || `No METAR report found for ${icao}`);
      }

      const metar = data.metar;
      updateMetarStatusCard(metar);
      if (skyViewer) {
        skyViewer.setWeatherConditions({ metar: metar });
      }
      const cover = metar.cover || 'CLR';
      const cat = metar.flight_category || metar.flt_cat || 'VFR';
      showToast(`METAR loaded for ${icao}: ${cover}, ${cat}`, 'success');
    } catch (e) {
      showToast(e.message || 'Error fetching METAR', 'error');
      const summary = document.getElementById('metar-summary-text');
      if (summary) summary.textContent = `Error: ${e.message}`;
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = 'Test METAR';
    }
  });
}

function initDiagnosticsControls() {
  const diagEnv = document.getElementById('diag-app-env');
  const diagArch = document.getElementById('diag-host-arch');
  const diagUptime = document.getElementById('diag-uptime');
  const btnCopy = document.getElementById('btn-copy-diagnostics');
  const btnDownloadDiag = document.getElementById('btn-download-diagnostics');
  const btnToggleLogs = document.getElementById('btn-toggle-view-logs');
  const btnDownloadLogs = document.getElementById('btn-download-logs');
  const btnRefreshLogs = document.getElementById('btn-refresh-logs');
  const containerLogs = document.getElementById('container-live-logs');
  const preLogs = document.getElementById('pre-live-logs');

  async function refreshDiagHeader() {
    try {
      const res = await fetch('/api/system/diagnostic');
      if (res.ok) {
        const data = await res.json();
        if (diagEnv) diagEnv.textContent = `SkyMosaic v${data.version}`;
        if (diagArch) diagArch.textContent = `${data.platform?.system || ''} ${data.platform?.machine || ''}`;
        const upMins = Math.floor((data.uptime_seconds || 0) / 60);
        if (diagUptime) diagUptime.textContent = `${upMins}m (${Math.round(data.uptime_seconds || 0)}s)`;
        const headerPill = document.getElementById('app-header-version-pill');
        if (headerPill) headerPill.textContent = `v${data.version}`;
        const sysBadge = document.getElementById('system-version-badge');
        if (sysBadge) sysBadge.textContent = `v${data.version}`;
      }
    } catch (e) {
      console.warn("Could not fetch diagnostic metadata:", e);
    }
  }

  refreshDiagHeader();

  btnCopy?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/system/diagnostic');
      const data = await res.json();
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      showToast('Diagnostics JSON copied to clipboard!', 'success');
    } catch (e) {
      showToast('Failed to copy diagnostics', 'error');
    }
  });

  btnDownloadDiag?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/system/diagnostic');
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skymosaic_diagnostics_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Downloaded diagnostic report!', 'success');
    } catch (e) {
      showToast('Failed to download diagnostics', 'error');
    }
  });

  async function loadLogs() {
    if (!preLogs) return;
    preLogs.textContent = 'Loading container logs...';
    try {
      const res = await fetch('/api/system/logs?limit=250');
      const text = await res.text();
      preLogs.textContent = text || '(No logs available)';
      preLogs.scrollTop = preLogs.scrollHeight;
    } catch (e) {
      preLogs.textContent = `Error fetching logs: ${e.message}`;
    }
  }

  btnToggleLogs?.addEventListener('click', () => {
    if (!containerLogs) return;
    const isHidden = containerLogs.style.display === 'none';
    containerLogs.style.display = isHidden ? 'block' : 'none';
    btnToggleLogs.textContent = isHidden ? '🙈 Hide Container Logs' : '📜 View Live Container Logs';
    if (isHidden) {
      loadLogs();
    }
  });

  btnRefreshLogs?.addEventListener('click', () => {
    loadLogs();
  });

  btnDownloadLogs?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/system/logs?limit=500');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skymosaic_logs_${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Downloaded container logs!', 'success');
    } catch (e) {
      showToast('Failed to download logs', 'error');
    }
  });
}



