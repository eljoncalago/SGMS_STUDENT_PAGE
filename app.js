/* ═══════════════════════════════════════════════════════════════
   Student Grade Portal — Application Logic
   ═══════════════════════════════════════════════════════════════ */

// ── CONFIGURATION ─────────────────────────────────────────────
// PASTE your deployed Apps Script Web App URL here.
// You get this URL after deploying the Apps Script backend (see README).
var API_URL = 'https://script.google.com/macros/s/AKfycbyn9T3pVrC-I_QbObizVSH_BH6ObSBJcbxEYhmUmH9SPNq3JHOGGZa3n8LseS85oWXk/exec';

// ── State ────────────────────────────────────────────────────
var cameraStream = null;
var scanCanvas = null;
var scanCanvasCtx = null;
var scanning = false;
var scanRetryCount = 0;
var maxScanRetries = 50; // ~5 seconds at 100ms intervals

// ── Screen Management ────────────────────────────────────────

function showScreen(id) {
  var screens = document.querySelectorAll('.screen');
  for (var i = 0; i < screens.length; i++) {
    screens[i].classList.remove('active');
  }
  var target = document.getElementById(id);
  if (target) {
    target.classList.add('active');
    window.scrollTo(0, 0);
  }
}

function resetToWelcome() {
  stopCameraScan();
  showScreen('screen-welcome');
}

// ── Camera Scanning ───────────────────────────────────────────

function startCameraScan() {
  showScreen('screen-scan');
  document.getElementById('scan-loading').style.display = 'flex';

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    document.getElementById('scan-loading').style.display = 'none';
    showError(
      'Camera Not Supported',
      'Your browser does not support camera scanning. Please try the "Upload QR Image" option instead, or use a modern browser like Chrome or Safari.'
    );
    return;
  }

  navigator.mediaDevices
    .getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } }
    })
    .then(function(stream) {
      cameraStream = stream;
      var video = document.getElementById('camera-stream');
      video.srcObject = stream;
      video.setAttribute('playsinline', true);
      video.play();

      video.addEventListener('loadedmetadata', function() {
        document.getElementById('scan-loading').style.display = 'none';
        startQRDetection();
      });
    })
    .catch(function(err) {
      document.getElementById('scan-loading').style.display = 'none';
      var msg = 'Unable to access camera. ';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Camera access was denied. Please allow camera permission in your browser settings and try again, or use "Upload QR Image" instead.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'No camera found on this device. Please use "Upload QR Image" instead.';
      } else if (err.name === 'NotReadableError') {
        msg = 'Camera is already in use by another app. Please close it and try again.';
      } else {
        msg += err.message || 'Please try uploading a QR image instead.';
      }
      showError('Camera Error', msg);
    });
}

function stopCameraScan() {
  scanning = false;
  if (cameraStream) {
    var tracks = cameraStream.getTracks();
    for (var i = 0; i < tracks.length; i++) {
      tracks[i].stop();
    }
    cameraStream = null;
  }
}

function startQRDetection() {
  scanning = true;
  scanRetryCount = 0;

  var video = document.getElementById('camera-stream');

  if (!scanCanvas) {
    scanCanvas = document.createElement('canvas');
    scanCanvasCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
  }

  function detect() {
    if (!scanning || !cameraStream) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
      scanCanvas.width = video.videoWidth;
      scanCanvas.height = video.videoHeight;
      scanCanvasCtx.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);

      var imageData = scanCanvasCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);

      if (typeof jsQR !== 'undefined') {
        var code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert'
        });

        if (code && code.data) {
          scanning = false;
          stopCameraScan();
          processScannedToken(code.data);
          return;
        }
      }

      scanRetryCount++;
      if (scanRetryCount > maxScanRetries) {
        // Keep trying — the scanner runs continuously until a QR is found
        scanRetryCount = 0;
      }
    }

    requestAnimationFrame(detect);
  }

  detect();
}

// ── QR Image Upload ──────────────────────────────────────────

function triggerUpload() {
  var input = document.getElementById('file-input');
  if (input) input.click();
}

function handleFileUpload(event) {
  var file = event.target.files && event.target.files[0];
  if (!file) return;

  // Reset input so the same file can be selected again
  event.target.value = '';

  showScreen('screen-loading');

  var reader = new FileReader();
  reader.onload = function(e) {
    var img = new Image();
    img.onload = function() {
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d', { willReadFrequently: true });

      // Scale image down if very large (for performance)
      var maxSize = 1200;
      var scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      var imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      if (typeof jsQR === 'undefined') {
        showError('Scanner Not Loaded', 'The QR scanner library failed to load. Please check your internet connection and refresh the page.');
        return;
      }

      var code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth'
      });

      if (code && code.data) {
        processScannedToken(code.data);
      } else {
        showError(
          'QR Not Found',
          'Could not read a QR code from this image. Please make sure the image is clear and the QR code is fully visible, then try again.'
        );
      }
    };
    img.onerror = function() {
      showError('Invalid Image', 'Could not load this image file. Please try a different image.');
    };
    img.src = e.target.result;
  };
  reader.onerror = function() {
    showError('File Error', 'Could not read this file. Please try again.');
  };
  reader.readAsDataURL(file);
}

// ── Token Processing ─────────────────────────────────────────

function processScannedToken(rawData) {
  var token = '';

  if (!rawData) {
    showError('Invalid QR Code', 'This QR code does not contain any data. Please scan your student QR code.');
    return;
  }

  // The existing system encodes ONLY the token string in the QR code.
  // But we handle a few edge cases just in case:
  // 1. Raw token (most common): "A7B3K9M2XQ1P"
  // 2. URL with token as query param: "https://...?token=A7B3K9M2XQ1P"
  // 3. URL with data param (from qrserver): "https://...?data=A7B3K9M2XQ1P"

  rawData = rawData.trim();

  if (rawData.startsWith('http://') || rawData.startsWith('https://')) {
    try {
      var url = new URL(rawData);
      token = url.searchParams.get('token') || url.searchParams.get('data') || '';
    } catch (e) {
      token = '';
    }
  } else {
    token = rawData;
  }

  if (!token) {
    showError(
      'Invalid QR Code',
      'This QR code does not contain a valid student token. Please make sure you are scanning the QR code given by your teacher.'
    );
    return;
  }

  // Tokens are 12 chars (A-Z, 0-9), but we accept any alphanumeric token
  token = token.toUpperCase().trim();

  if (token.length < 4) {
    showError(
      'Invalid QR Code',
      'This QR code appears to be too short to be a valid student code. Please scan your student QR code.'
    );
    return;
  }

  fetchStudentData(token);
}

// ── API Call ─────────────────────────────────────────────────

function fetchStudentData(token) {
  showScreen('screen-loading');

  if (!API_URL || API_URL === 'PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE') {
    showError(
      'Setup Required',
      'The portal has not been configured yet. The API URL needs to be set in the app.js file. Please contact your administrator.'
    );
    return;
  }

  var controller = new AbortController();
  var timeoutId = setTimeout(function() { controller.abort(); }, 15000);

  fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'getStudentByToken',
      payload: { token: token }
    }),
    signal: controller.signal
  })
    .then(function(response) {
      clearTimeout(timeoutId);
      if (!response.ok) {
        throw new Error('Server returned status ' + response.status);
      }
      return response.json();
    })
    .then(function(data) {
      if (data.success) {
        renderDashboard(data);
        showScreen('screen-dashboard');
      } else {
        var msg = data.message || 'Student record not found.';
        if (msg.indexOf('Invalid') !== -1 || msg.indexOf('inactive') !== -1) {
          showError('Invalid QR Code', msg);
        } else if (msg.indexOf('not found') !== -1) {
          showError('Student Not Found', 'No student record was found for this QR code. Please check with your teacher.');
        } else {
          showError('Error', msg);
        }
      }
    })
    .catch(function(err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        showError('Connection Timeout', 'The request took too long. Please check your internet connection and try again.');
      } else if (err.message && err.message.indexOf('Failed to fetch') !== -1) {
        showError(
          'Connection Error',
          'Could not connect to the server. Please check your internet connection and try again. If the problem continues, the portal may be temporarily unavailable.'
        );
      } else {
        showError('Error', 'Something went wrong while retrieving your record. Please try again. ' + (err.message || ''));
      }
    });
}

// ── Dashboard Rendering ──────────────────────────────────────

function renderDashboard(data) {
  var student = data.student;
  var grades = data.grades;
  var activities = data.activities;

  // Student card
  var initials = getInitials(student.englishName || student.thaiName || '?');
  document.getElementById('student-avatar').textContent = initials;
  document.getElementById('student-name').textContent = student.englishName || student.thaiName || 'Unknown Student';
  document.getElementById('student-id').textContent = 'ID: ' + student.studentId;

  // Meta chips
  var metaHtml = '';
  if (student.gradeLevel) metaHtml += '<span class="meta-chip">Grade ' + escapeHtml(student.gradeLevel) + '</span>';
  if (student.sectionNumber) metaHtml += '<span class="meta-chip">Section ' + escapeHtml(student.sectionNumber) + '</span>';
  if (student.classNumber) metaHtml += '<span class="meta-chip">Class ' + escapeHtml(student.classNumber) + '</span>';
  if (student.status && student.status !== 'Active') metaHtml += '<span class="meta-chip">' + escapeHtml(student.status) + '</span>';
  document.getElementById('student-meta').innerHTML = metaHtml;

  // Overall grade
  document.getElementById('overall-grade-value').textContent = grades.overallGrade.toFixed(1);
  document.getElementById('overall-grade-percent').textContent = '%';

  var badge = document.getElementById('overall-grade-badge');
  if (grades.overallPassed) {
    badge.textContent = 'PASSED';
    badge.className = 'overall-grade-badge badge-pass';
  } else {
    badge.textContent = 'FAILED';
    badge.className = 'overall-grade-badge badge-fail';
  }

  // Grades list
  renderGrades(grades.termGrades || []);

  // Activities list
  renderActivities(activities || []);
}

function renderGrades(termGrades) {
  var container = document.getElementById('grades-list');

  if (!termGrades || termGrades.length === 0) {
    container.innerHTML = emptyStateHtml('No Grades Available', 'Your grades have not been published yet.');
    return;
  }

  var html = '';
  for (var i = 0; i < termGrades.length; i++) {
    var term = termGrades[i];
    html += '<div class="grade-term-card">';
    html += '<div class="grade-term-header" onclick="toggleGradeTerm(' + i + ')">';
    html += '  <div class="grade-term-name">' + escapeHtml(term.termName) + '</div>';
    html += '  <div class="grade-term-right">';
    html += '    <span class="grade-term-weight">Weight: ' + escapeHtml(String(term.weight)) + '%</span>';
    html += '    <span class="grade-term-score">' + term.rawPercentage.toFixed(1) + '%</span>';
    html += '    <svg class="grade-term-chevron" id="chevron-' + i + '" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
    html += '  </div>';
    html += '</div>';
    html += '<div class="grade-term-body" id="grade-body-' + i + '">';

    if (term.activities && term.activities.length > 0) {
      for (var j = 0; j < term.activities.length; j++) {
        var act = term.activities[j];
        html += '<div class="grade-activity-row">';
        html += '  <div class="grade-activity-name">' + escapeHtml(act.activityName) + '</div>';
        if (act.hasScore) {
          html += '  <div class="grade-activity-score">' + act.rawScore + ' / ' + act.maxScore + '</div>';
        } else {
          html += '  <div class="grade-activity-score no-score">Not scored</div>';
        }
        html += '</div>';
      }
    } else {
      html += '<div class="empty-state" style="padding:var(--sp-4)"><p class="empty-state-text">No activities in this term.</p></div>';
    }

    html += '</div></div>';
  }

  container.innerHTML = html;
}

function toggleGradeTerm(index) {
  var body = document.getElementById('grade-body-' + index);
  var chevron = document.getElementById('chevron-' + index);
  if (body.classList.contains('expanded')) {
    body.classList.remove('expanded');
    chevron.classList.remove('expanded');
  } else {
    body.classList.add('expanded');
    chevron.classList.add('expanded');
  }
}

function renderActivities(activities) {
  var container = document.getElementById('activities-list');

  if (!activities || activities.length === 0) {
    container.innerHTML = emptyStateHtml('No Activities', 'No activities have been published yet.');
    return;
  }

  var html = '';
  for (var i = 0; i < activities.length; i++) {
    var act = activities[i];
    var hasScore = act.hasScore;
    var iconClass = hasScore ? 'activity-icon has-score' : 'activity-icon no-score';

    html += '<div class="activity-card">';
    html += '  <div class="' + iconClass + '">';
    if (hasScore) {
      html += '    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    } else {
      html += '    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    }
    html += '  </div>';
    html += '  <div class="activity-info">';
    html += '    <div class="activity-name">' + escapeHtml(act.activityName) + '</div>';
    html += '    <div class="activity-type">' + escapeHtml(act.activityType || 'General') + '</div>';
    html += '  </div>';
    html += '  <div class="activity-score-display">';
    if (hasScore) {
      html += '    <div class="activity-score-value">' + act.rawScore + '</div>';
      html += '    <div class="activity-score-max">/ ' + act.maxScore + '</div>';
    } else {
      html += '    <div class="activity-score-pending">Pending</div>';
    }
    html += '  </div>';
    html += '</div>';
  }

  container.innerHTML = html;
}

// ── Tab Switching ────────────────────────────────────────────

function switchTab(tab) {
  var tabs = document.querySelectorAll('.section-tab');
  var contents = document.querySelectorAll('.tab-content');

  for (var i = 0; i < tabs.length; i++) {
    tabs[i].classList.remove('active');
  }
  for (var j = 0; j < contents.length; j++) {
    contents[j].classList.remove('active');
  }

  document.getElementById('tab-' + tab).classList.add('active');
  document.getElementById('tab-content-' + tab).classList.add('active');
}

// ── Error Handling ───────────────────────────────────────────

function showError(title, message) {
  document.getElementById('error-title').textContent = title;
  document.getElementById('error-message').textContent = message;
  document.getElementById('error-overlay').classList.add('active');
}

function dismissError() {
  document.getElementById('error-overlay').classList.remove('active');
  // Return to welcome screen if we're not already on dashboard
  var dashboard = document.getElementById('screen-dashboard');
  var welcome = document.getElementById('screen-welcome');
  if (!dashboard.classList.contains('active') && !welcome.classList.contains('active')) {
    showScreen('screen-welcome');
  }
}

// ── Toast ────────────────────────────────────────────────────

function showToast(message) {
  var toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(function() {
    toast.classList.remove('show');
  }, 3000);
}

// ── Utilities ────────────────────────────────────────────────

function getInitials(name) {
  if (!name) return '?';
  var parts = name.trim().split(/\s+/);
  if (parts.length === 1) {
    return parts[0].substring(0, 2).toUpperCase();
  }
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function emptyStateHtml(title, text) {
  return '<div class="empty-state">' +
    '<div class="empty-state-icon">' +
    '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>' +
    '<polyline points="14 2 14 8 20 8"/>' +
    '</svg>' +
    '</div>' +
    '<div class="empty-state-title">' + escapeHtml(title) + '</div>' +
    '<div class="empty-state-text">' + escapeHtml(text) + '</div>' +
    '</div>';
}

// ── Page lifecycle ────────────────────────────────────────────

window.addEventListener('beforeunload', function() {
  stopCameraScan();
});

// Handle visibility change — stop camera when tab is hidden
document.addEventListener('visibilitychange', function() {
  if (document.hidden && cameraStream) {
    stopCameraScan();
    var scanScreen = document.getElementById('screen-scan');
    if (scanScreen.classList.contains('active')) {
      showScreen('screen-welcome');
    }
  }
});
