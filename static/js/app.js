(function () {
  'use strict';

  let currentFilter = 'all';

  // ===== Toast =====
  function showToast(message, type) {
    var container = document.getElementById('toastContainer');
    if (!container) return;

    var icons = { success: '\u2705', error: '\u274C', info: '\u2139\uFE0F' };
    var toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.innerHTML = '<span class="toast-icon">' + (icons[type] || '') + '</span>' + message;
    container.appendChild(toast);

    setTimeout(function () {
      toast.style.animation = 'slideOut 0.3s ease-in forwards';
      setTimeout(function () { toast.remove(); }, 300);
    }, 3500);
  }

  // ===== File Upload Preview =====
  function initFileUpload() {
    var fileInput = document.getElementById('images');
    var previewArea = document.getElementById('previewArea');
    if (!fileInput || !previewArea) return;

    fileInput.addEventListener('change', function () {
      previewArea.innerHTML = '';
      var files = Array.from(fileInput.files);
      files.forEach(function (file, index) {
        if (!file.type.startsWith('image/')) return;
        var reader = new FileReader();
        reader.onload = function (e) {
          var div = document.createElement('div');
          div.className = 'preview-item';
          div.innerHTML = '<img src="' + e.target.result + '" alt="Preview">' +
            '<button class="remove-btn" data-index="' + index + '" type="button">&times;</button>';
          previewArea.appendChild(div);

          div.querySelector('.remove-btn').addEventListener('click', function () {
            var dt = new DataTransfer();
            var remaining = Array.from(fileInput.files).filter(function (_, i) { return i !== index; });
            remaining.forEach(function (f) { dt.items.add(f); });
            fileInput.files = dt.files;
            previewArea.removeChild(div);
          });
        };
        reader.readAsDataURL(file);
      });
    });
  }

  // ===== Form Submission =====
  function initForm() {
    var form = document.getElementById('workForm');
    if (!form) return;

    form.addEventListener('submit', async function (e) {
      e.preventDefault();

      var formData = new FormData(form);

      // Validate required fields client-side
      var required = ['firstName', 'lastName', 'phone', 'vehicleType', 'vehicleModel', 'budget', 'description'];
      for (var i = 0; i < required.length; i++) {
        var val = formData.get(required[i]);
        if (!val || !val.toString().trim()) {
          showToast('Please fill in all required fields.', 'error');
          return;
        }
      }

      try {
        var response = await fetch('/api/submissions', {
          method: 'POST',
          body: formData
        });

        var result = await response.json();

        if (!response.ok) {
          showToast(result.error || 'Failed to submit request.', 'error');
          return;
        }

        showToast('Request submitted successfully!', 'success');
        form.reset();
        document.getElementById('previewArea').innerHTML = '';

        setTimeout(function () {
          window.location.href = '/dashboard';
        }, 1500);

      } catch (err) {
        showToast('Network error. Please try again.', 'error');
      }
    });
  }

  // ===== Dashboard =====
  var submissions = [];

  function loadSubmissions() {
    return fetch('/api/submissions')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        submissions = data;
        renderDashboard();
      })
      .catch(function () {
        showToast('Failed to load submissions.', 'error');
      });
  }

  function getFiltered() {
    if (currentFilter === 'all') return submissions;
    return submissions.filter(function (s) { return s.status === currentFilter; });
  }

  function esc(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function formatDate(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: 'numeric', minute: '2-digit'
    });
  }

  function renderDashboard() {
    var grid = document.getElementById('submissionsGrid');
    if (!grid) return;

    var filtered = getFiltered();
    var total = submissions.length;
    var pending = submissions.filter(function (s) { return s.status === 'pending'; }).length;
    var accepted = submissions.filter(function (s) { return s.status === 'accepted'; }).length;

    var elTotal = document.getElementById('statTotal');
    var elPending = document.getElementById('statPending');
    var elAccepted = document.getElementById('statAccepted');
    var elCount = document.getElementById('filterCount');

    if (elTotal) elTotal.textContent = total;
    if (elPending) elPending.textContent = pending;
    if (elAccepted) elAccepted.textContent = accepted;
    if (elCount) elCount.textContent = 'Showing ' + filtered.length + ' request' + (filtered.length !== 1 ? 's' : '');

    if (filtered.length === 0) {
      grid.innerHTML =
        '<div class="empty-state">' +
        '<div class="empty-icon">&#128663;</div>' +
        '<h3>' + (total === 0 ? 'No work requests yet' : 'No ' + currentFilter + ' requests') + '</h3>' +
        '<p>' + (total === 0 ? 'When clients submit vehicle work requests, they\'ll show up here.' : 'No requests match the current filter.') + '</p>' +
        (total === 0 ? '<a href="/" class="btn btn-primary" style="width:auto;display:inline-flex">&#43; Create a Request</a>' : '') +
        '</div>';
      return;
    }

    grid.innerHTML = filtered.map(buildCard).join('');

    filtered.forEach(function (s) {
      var card = document.getElementById('card-' + s.id);
      if (!card) return;

      card.querySelectorAll('.thumb').forEach(function (el) {
        el.addEventListener('click', function () { openModal(s.id); });
      });

      var viewBtn = card.querySelector('.view-detail');
      if (viewBtn) viewBtn.addEventListener('click', function () { openModal(s.id); });

      var acceptBtn = card.querySelector('.btn-accept');
      if (acceptBtn) acceptBtn.addEventListener('click', function () { updateStatus(s.id, 'accepted'); });

      var declineBtn = card.querySelector('.btn-decline');
      if (declineBtn) declineBtn.addEventListener('click', function () { updateStatus(s.id, 'declined'); });

      var deleteBtn = card.querySelector('.btn-delete');
      if (deleteBtn) deleteBtn.addEventListener('click', function () { deleteSubmission(s.id); });
    });
  }

  function buildCard(s) {
    var vehicleIcon = s.vehicleType === 'Electric' ? '\u26A1' : '\uD83D\uDE97';
    var statusLabel = s.status.charAt(0).toUpperCase() + s.status.slice(1);

    var imagesHtml = '';
    if (s.images && s.images.length > 0) {
      imagesHtml = '<div class="images-row">';
      var maxPreview = Math.min(s.images.length, 4);
      for (var i = 0; i < maxPreview; i++) {
        imagesHtml += '<div class="thumb"><img src="' + s.images[i] + '" alt="Vehicle photo"></div>';
      }
      if (s.images.length > 4) {
        imagesHtml += '<div class="thumb" style="display:flex;align-items:center;justify-content:center;background:var(--bg-input);color:var(--text-secondary);font-size:0.85rem;font-weight:600;">+' + (s.images.length - 4) + '</div>';
      }
      imagesHtml += '</div>';
    }

    var actionsHtml = '';
    if (s.status === 'pending') {
      actionsHtml =
        '<button class="btn-accept">&#10003; Accept</button>' +
        '<button class="btn-decline">&#10007; Decline</button>' +
        '<button class="btn-delete" title="Delete">&#128465;</button>';
    } else {
      actionsHtml =
        '<button class="view-detail btn-secondary" style="flex:1;border:1px solid var(--border-color);background:transparent;color:var(--text-secondary);border-radius:var(--radius-sm);font-family:Inter;font-size:0.85rem;font-weight:600;cursor:pointer;padding:10px;transition:var(--transition);">View Details</button>' +
        '<button class="btn-delete" title="Delete">&#128465;</button>';
    }

    return '<div class="submission-card" id="card-' + s.id + '">' +
      '<div class="card-top">' +
        '<div class="client-info">' +
          '<h3>' + esc(s.firstName) + ' ' + esc(s.lastName) + '</h3>' +
          '<div class="phone">' + esc(s.phone) + '</div>' +
        '</div>' +
        '<span class="status-badge ' + s.status + '">' + statusLabel + '</span>' +
      '</div>' +
      '<div class="vehicle-info">' +
        '<div class="tag ' + (s.vehicleType === 'Electric' ? 'electric' : 'gas') + '"><span class="icon">' + vehicleIcon + '</span>' + esc(s.vehicleType) + '</div>' +
        '<div class="tag">' + esc(s.vehicleModel) + '</div>' +
        '<div class="tag">' + formatDate(s.createdAt) + '</div>' +
      '</div>' +
      (s.budget ? '<div class="budget"><span class="dollar">$</span><span class="price">' + esc(s.budget) + '</span></div>' : '') +
      '<div class="description">' + esc(s.description) + '</div>' +
      imagesHtml +
      '<div class="card-actions">' + actionsHtml + '</div>' +
    '</div>';
  }

  // ===== API Calls =====
  function updateStatus(id, status) {
    fetch('/api/submissions/' + id + '/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: status })
    })
      .then(function (r) { return r.json(); })
      .then(function (result) {
        if (result.success) {
          showToast('Request ' + status + ' successfully.', status === 'accepted' ? 'success' : 'info');
          closeModal();
          loadSubmissions();
        } else {
          showToast('Failed to update status.', 'error');
        }
      })
      .catch(function () { showToast('Network error.', 'error'); });
  }

  function deleteSubmission(id) {
    if (!confirm('Delete this work request permanently?')) return;

    fetch('/api/submissions/' + id, { method: 'DELETE' })
      .then(function (r) { return r.json(); })
      .then(function (result) {
        if (result.success) {
          showToast('Request deleted.', 'info');
          closeModal();
          loadSubmissions();
        } else {
          showToast('Failed to delete.', 'error');
        }
      })
      .catch(function () { showToast('Network error.', 'error'); });
  }

  // ===== Modal =====
  function openModal(id) {
    var overlay = document.getElementById('detailModal');
    var title = document.getElementById('modalTitle');
    var body = document.getElementById('modalBody');
    if (!overlay || !body) return;

    var sub = submissions.find(function (s) { return s.id === id; });
    if (!sub) return;

    title.textContent = sub.firstName + ' ' + sub.lastName + ' – Request Details';

    var imagesHtml = '';
    if (sub.images && sub.images.length > 0) {
      imagesHtml = '<div class="modal-images">';
      sub.images.forEach(function (img) {
        imagesHtml += '<img src="' + img + '" alt="Vehicle">';
      });
      imagesHtml += '</div>';
    }

    var actionsHtml = '';
    if (sub.status === 'pending') {
      actionsHtml =
        '<div style="display:flex;gap:10px;margin-top:24px;padding-top:20px;border-top:1px solid var(--border-color)">' +
        '<button class="btn btn-success" id="modalAccept" style="flex:1">&#10003; Accept</button>' +
        '<button class="btn btn-danger" id="modalDecline" style="flex:1">&#10007; Decline</button>' +
        '</div>';
    }

    body.innerHTML =
      '<div class="detail-grid">' +
        '<div class="detail-item"><div class="detail-label">Status</div><div class="detail-value" style="text-transform:capitalize">' + sub.status + '</div></div>' +
        '<div class="detail-item"><div class="detail-label">Submitted</div><div class="detail-value">' + formatDate(sub.createdAt) + '</div></div>' +
        '<div class="detail-item"><div class="detail-label">Client</div><div class="detail-value">' + esc(sub.firstName) + ' ' + esc(sub.lastName) + '</div></div>' +
        '<div class="detail-item"><div class="detail-label">Phone</div><div class="detail-value">' + esc(sub.phone) + '</div></div>' +
        '<div class="detail-item"><div class="detail-label">Vehicle Type</div><div class="detail-value">' + esc(sub.vehicleType) + '</div></div>' +
        '<div class="detail-item"><div class="detail-label">Model / Year</div><div class="detail-value">' + esc(sub.vehicleModel) + '</div></div>' +
        '<div class="detail-item"><div class="detail-label">Budget</div><div class="detail-value budget"><span class="dollar">$</span><span class="price">' + esc(sub.budget) + '</span></div></div>' +
        '<div class="detail-item full"><div class="detail-label">Description</div><div class="detail-value">' + esc(sub.description) + '</div></div>' +
      '</div>' +
      imagesHtml +
      actionsHtml;

    overlay.classList.add('active');
    document.body.style.overflow = 'hidden';

    var acceptBtn = document.getElementById('modalAccept');
    var declineBtn = document.getElementById('modalDecline');
    if (acceptBtn) acceptBtn.addEventListener('click', function () { updateStatus(sub.id, 'accepted'); });
    if (declineBtn) declineBtn.addEventListener('click', function () { updateStatus(sub.id, 'declined'); });
  }

  function closeModal() {
    var overlay = document.getElementById('detailModal');
    if (overlay) {
      overlay.classList.remove('active');
      document.body.style.overflow = '';
    }
  }

  function initModal() {
    var overlay = document.getElementById('detailModal');
    var closeBtn = document.getElementById('modalClose');
    if (!overlay || !closeBtn) return;

    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
    });
  }

  // ===== Filters =====
  function initFilters() {
    var btns = document.querySelectorAll('.filter-btn');
    if (!btns.length) return;

    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        btns.forEach(function (b) { b.classList.remove('active'); });
        this.classList.add('active');
        currentFilter = this.dataset.filter;
        renderDashboard();
      });
    });
  }

  // ===== Init =====
  function init() {
    var isDashboard = document.querySelector('.dashboard-header');

    if (isDashboard) {
      initFilters();
      initModal();
      loadSubmissions();
    }

    initFileUpload();
    initForm();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
