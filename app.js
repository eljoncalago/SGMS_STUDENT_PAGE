/* ═══════════════════════════════════════════════════════════════
   Student Grade Portal — Application Logic
   ═══════════════════════════════════════════════════════════════ */

// ── CONFIGURATION ─────────────────────────────────────────────
// PASTE your deployed Apps Script Web App URL here.
// You get this URL after deploying the Apps Script backend (see README).
var API_URL = 'https://script.google.com/macros/s/AKfycbynwJWQOQ05-L_NcPtOW1IdmOPMx2dMEMBOF_BiOUjqacm9AvKx1jz_iqH3f-dNTAcK/exec';

// ── State ────────────────────────────────────────────────────
var html5QrCode = null;
var scanning = false;
var lastScannedToken = '';
var lastScanTime = 0;
var SAME_TOKEN_COOLDOWN_MS = 3000;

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

// ── Camera Scanning (html5-qrcode) ────────────────────────────

function startCameraScan() {
  showScreen('screen-scan');
  document.getElementById('scan-loading').style.display = 'flex';

  if (typeof Html5Qrcode === 'undefined') {
    document.getElementById('scan-loading').style.display = 'none';
    showError(
      'Scanner Not Loaded',
      'The QR scanner library failed to load. Please check your internet connection and refresh the page.'
    );
    return;
  }

  html5QrCode = new Html5Qrcode('qr-reader', { verbose: false });

  var config = {
    fps: 10,
    qrbox: { width: 240, height: 240 },
    aspectRatio: 1.0,
    disableFlip: false
  };

  html5QrCode
    .start(
      { facingMode: 'environment' },
      config,
      onScanSuccess,
      function(scanError) {
        // Per-frame decode errors are normal — the library keeps trying
      }
    )
    .then(function() {
      document.getElementById('scan-loading').style.display = 'none';
      scanning = true;
    })
    .catch(function(err) {
      document.getElementById('scan-loading').style.display = 'none';
      html5QrCode = null;

      var msg = 'Unable to access camera. ';
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError' ||
                  String(err).indexOf('Permission') !== -1 ||
                  String(err).indexOf('NotAllowed') !== -1)) {
        msg = 'Camera access was denied. Please allow camera permission in your browser settings and try again, or use "Upload QR Image" instead.';
      } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError' ||
                         String(err).indexOf('Not Found') !== -1 ||
                         String(err).indexOf('NotFoundError') !== -1)) {
        msg = 'No camera found on this device. Please use "Upload QR Image" instead.';
      } else if (err && (err.name === 'NotReadableError' ||
                         String(err).indexOf('NotReadable') !== -1)) {
        msg = 'Camera is already in use by another app. Please close it and try again.';
      } else {
        msg += (err && err.message) ? err.message : String(err || 'Please try uploading a QR image instead.');
      }
      showError('Camera Error', msg);
    });
}

function onScanSuccess(decodedText) {
  var token = String(decodedText || '').trim().toUpperCase();
  if (!token) return;

  // Cooldown to prevent the same QR being submitted dozens of times per second
  var now = Date.now();
  if (token === lastScannedToken && (now - lastScanTime) < SAME_TOKEN_COOLDOWN_MS) {
    return;
  }
  lastScannedToken = token;
  lastScanTime = now;

  stopCameraScan();
  processScannedToken(decodedText);
}

function stopCameraScan() {
  scanning = false;
  if (html5QrCode) {
    var instance = html5QrCode;
    html5QrCode = null;
    instance
      .stop()
      .then(function() {
        instance.clear();
      })
      .catch(function() {
        // Ignore — camera may already be stopped
      });
  }
}

// ── QR Image Upload (html5-qrcode scanFile) ──────────────────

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

  if (typeof Html5Qrcode === 'undefined') {
    showError('Scanner Not Loaded', 'The QR scanner library failed to load. Please check your internet connection and refresh the page.');
    return;
  }

  // Use a temporary element for file scanning
  var tempId = 'temp-qr-reader';
  var tempDiv = document.createElement('div');
  tempDiv.id = tempId;
  tempDiv.style.display = 'none';
  document.body.appendChild(tempDiv);

  var tempScanner = new Html5Qrcode(tempId, { verbose: false });

  tempScanner
    .scanFile(file, true)
    .then(function(decodedText) {
      tempScanner.clear();
      document.body.removeChild(tempDiv);
      processScannedToken(decodedText);
    })
    .catch(function(err) {
      try { tempScanner.clear(); } catch (e) {}
      if (document.body.contains(tempDiv)) document.body.removeChild(tempDiv);
      showError(
        'QR Not Found',
        'Could not read a QR code from this image. Please make sure the image is clear and the QR code is fully visible, then try again.'
      );
    });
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
  var qrToken = data.qrToken || '';

  // Student card
  var initials = getInitials(student.englishName || student.thaiName || '?');
  document.getElementById('student-avatar').textContent = initials;
  document.getElementById('student-name').textContent = student.englishName || student.thaiName || 'Unknown Student';
  document.getElementById('student-thai-name').textContent = student.thaiName || '';
  document.getElementById('student-id').textContent = 'ID: ' + student.studentId;

  // QR code image (same as what was scanned)
  var qrImg = document.getElementById('student-qr');
  if (qrToken) {
    qrImg.src = 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=' + encodeURIComponent(qrToken);
    qrImg.style.display = 'block';
  } else {
    qrImg.style.display = 'none';
  }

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

  // Cumulative stages
  renderStages(grades.cumulativeStages || []);

  // Pass/fail guidance banner ("please see your teacher" etc.)
  renderStatusBanner(grades);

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
          if (act.rawScore === 0) {
            html += '  <div class="grade-activity-score zero-score">X (0 / ' + act.maxScore + ')</div>';
          } else {
            html += '  <div class="grade-activity-score">' + act.rawScore + ' / ' + act.maxScore + '</div>';
          }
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

function renderStages(stages) {
  var container = document.getElementById('stages-list');
  var card = document.getElementById('stages-card');

  if (!stages || stages.length === 0) {
    card.style.display = 'none';
    return;
  }

  card.style.display = 'block';

  var html = '';
  for (var i = 0; i < stages.length; i++) {
    var stage = stages[i];
    html += '<div class="stage-row">';
    html += '  <div class="stage-label">';
    html += '    <div class="stage-name">' + escapeHtml(stage.name) + '</div>';
    html += '    <div class="stage-sublabel">' + escapeHtml(stage.label) + '</div>';
    html += '  </div>';
    html += '  <div class="stage-right">';
    html += '    <div class="stage-score">' + stage.cumulativeScore.toFixed(1) + '</div>';
    html += '    <div class="stage-passing">Pass: ' + stage.passingScore + '</div>';
    var badgeClass = stage.passed ? 'stage-badge pass' : 'stage-badge fail';
    var badgeText = stage.passed ? 'PASS' : 'FAIL';
    html += '    <span class="' + badgeClass + '">' + badgeText + '</span>';
    html += '  </div>';
    html += '</div>';
  }

  container.innerHTML = html;
}

// ── Pass/Fail Guidance Banner ──────────────────────────────────

function renderStatusBanner(grades) {
  var banner = document.getElementById('status-banner');
  if (!banner) return;

  var stages = grades.cumulativeStages || [];
  var failedStages = [];
  for (var i = 0; i < stages.length; i++) {
    if (!stages[i].passed) failedStages.push(stages[i].name);
  }

  var isFailing = !grades.overallPassed || failedStages.length > 0;

  if (isFailing) {
    var reason;
    if (!grades.overallPassed && failedStages.length > 0) {
      reason = 'Your overall grade and ' + (failedStages.length === 1 ? failedStages[0] : failedStages.join(', ')) + ' are below the passing score.';
    } else if (!grades.overallPassed) {
      reason = 'Your overall grade is currently below the passing score.';
    } else {
      reason = (failedStages.length === 1 ? failedStages[0] + ' is' : failedStages.join(', ') + ' are') + ' currently below the passing score.';
    }

    banner.className = 'status-banner status-banner-warning';
    banner.innerHTML =
      '<div class="status-banner-icon">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>' +
      '<line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>' +
      '</svg></div>' +
      '<div class="status-banner-text">' +
      '<div class="status-banner-title">Please contact your teacher</div>' +
      '<div class="status-banner-message">' + escapeHtml(reason) + ' Reach out to your teacher for guidance and support.</div>' +
      '</div>';
    banner.style.display = 'flex';
  } else {
    banner.className = 'status-banner status-banner-success';
    banner.innerHTML =
      '<div class="status-banner-icon">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>' +
      '</svg></div>' +
      '<div class="status-banner-text">' +
      '<div class="status-banner-title">You\'re passing so far</div>' +
      '<div class="status-banner-message">Keep it up! If you have any questions about your grades, your teacher is always happy to help.</div>' +
      '</div>';
    banner.style.display = 'flex';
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
    var isZero = hasScore && act.rawScore === 0;
    var iconClass = isZero ? 'activity-icon no-score' : (hasScore ? 'activity-icon has-score' : 'activity-icon no-score');

    html += '<div class="activity-card">';
    html += '  <div class="' + iconClass + '">';
    if (isZero) {
      html += '    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    } else if (hasScore) {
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
    if (isZero) {
      html += '    <div class="activity-score-zero">X</div>';
      html += '    <div class="activity-score-max">/ ' + act.maxScore + '</div>';
    } else if (hasScore) {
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

// ── Download as JPEG ─────────────────────────────────────────

function downloadAsImage() {
  var area = document.getElementById('download-area');
  if (!area) return;

  showToast('Preparing image...');

  if (typeof html2canvas === 'undefined') {
    var script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
    script.onload = function() { doDownload(area); };
    script.onerror = function() {
      showError('Download Failed', 'Could not load the image capture library. Please check your internet connection and try again.');
    };
    document.head.appendChild(script);
  } else {
    doDownload(area);
  }
}

function doDownload(targetElement) {
  var studentName = document.getElementById('student-name').textContent || 'student';
  var fileName = 'grades-' + studentName.replace(/[^a-zA-Z0-9]/g, '_') + '.jpg';

  // Temporarily show both tab contents so they appear in the image
  var gradesTab = document.getElementById('tab-content-grades');
  var activitiesTab = document.getElementById('tab-content-activities');
  var gradesTabWasActive = gradesTab.classList.contains('active');
  var activitiesTabWasActive = activitiesTab.classList.contains('active');

  if (!gradesTabWasActive) gradesTab.classList.add('active');
  if (!activitiesTabWasActive) activitiesTab.classList.add('active');

  // Wait for QR image to load if present
  var qrImg = document.getElementById('student-qr');
  var qrPromise = Promise.resolve();
  if (qrImg && qrImg.src && !qrImg.complete) {
    qrPromise = new Promise(function(resolve) {
      qrImg.onload = resolve;
      qrImg.onerror = resolve;
      setTimeout(resolve, 3000);
    });
  }

  qrPromise.then(function() {
    return html2canvas(targetElement, {
      scale: 2,
      backgroundColor: '#f8fafc',
      useCORS: true,
      allowTaint: true,
      logging: false
    });
  })
    .then(function(canvas) {
      // Restore tab states
      if (!gradesTabWasActive) gradesTab.classList.remove('active');
      if (!activitiesTabWasActive) activitiesTab.classList.remove('active');

      var dataUrl = canvas.toDataURL('image/jpeg', 0.95);
      var link = document.createElement('a');
      link.href = dataUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast('Image saved');
    })
    .catch(function(err) {
      if (!gradesTabWasActive) gradesTab.classList.remove('active');
      if (!activitiesTabWasActive) activitiesTab.classList.remove('active');
      showError('Download Failed', 'Could not capture the image. ' + (err.message || 'Please try again.'));
    });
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
  if (document.hidden && html5QrCode) {
    stopCameraScan();
    var scanScreen = document.getElementById('screen-scan');
    if (scanScreen.classList.contains('active')) {
      showScreen('screen-welcome');
    }
  }
});