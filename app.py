import os
import json
import uuid
import datetime
import time
import logging
from functools import wraps
from flask import Flask, render_template, request, redirect, url_for, jsonify, send_from_directory, session

logging.basicConfig(level=logging.INFO, format='%(asctime)s [%(levelname)s] %(message)s')
logger = logging.getLogger(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_FOLDER = os.path.join(BASE_DIR, 'static', 'uploads')
DATA_FILE = os.path.join(BASE_DIR, 'submissions.json')
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'webp'}
LOGIN_ATTEMPTS = {}
RATE_LIMIT_WINDOW = 300
RATE_LIMIT_MAX = 10

os.makedirs(UPLOAD_FOLDER, exist_ok=True)

app = Flask(__name__,
            template_folder=os.path.join(BASE_DIR, 'templates'),
            static_folder=os.path.join(BASE_DIR, 'static'))
app.secret_key = os.environ.get('SECRET_KEY', uuid.uuid4().hex)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['PERMANENT_SESSION_LIFETIME'] = datetime.timedelta(hours=4)
app.config['SESSION_REFRESH_EACH_REQUEST'] = True

MECHANIC_USERNAME = os.environ.get('MECH_USERNAME', 'MadMotorMadness')
MECHANIC_PASSWORD = os.environ.get('MECH_PASSWORD', 'MadMotor420')


def load_submissions():
    if not os.path.exists(DATA_FILE):
        return []
    try:
        with open(DATA_FILE, 'r') as f:
            return json.load(f)
    except (json.JSONDecodeError, IOError):
        return []


def save_submissions(data):
    with open(DATA_FILE, 'w') as f:
        json.dump(data, f, indent=2)


def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get('mechanic_logged_in'):
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated


def check_rate_limit(ip):
    now = time.time()
    if ip in LOGIN_ATTEMPTS:
        window_start, count = LOGIN_ATTEMPTS[ip]
        if now - window_start > RATE_LIMIT_WINDOW:
            LOGIN_ATTEMPTS[ip] = (now, 1)
            return True
        if count >= RATE_LIMIT_MAX:
            return False
        LOGIN_ATTEMPTS[ip] = (window_start, count + 1)
        return True
    LOGIN_ATTEMPTS[ip] = (now, 1)
    return True


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/login', methods=['GET', 'POST'])
def login():
    if session.get('mechanic_logged_in'):
        return redirect(url_for('dashboard'))

    error = None
    if request.method == 'POST':
        ip = request.remote_addr or 'unknown'
        if not check_rate_limit(ip):
            logger.warning(f'Rate limit exceeded for {ip}')
            error = 'Too many attempts. Please wait a few minutes.'

        if not error:
            username = request.form.get('username', '').strip()
            password = request.form.get('password', '').strip()

            if username == MECHANIC_USERNAME and password == MECHANIC_PASSWORD:
                session.permanent = True
                session['mechanic_logged_in'] = True
                session.pop('_login_attempts', None)
                logger.info(f'Successful login from {ip}')
                return redirect(url_for('dashboard'))
            else:
                logger.info(f'Failed login attempt for "{username}" from {ip}')
                error = 'Invalid username or password.'

    return render_template('login.html', error=error)


@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


@app.route('/legal')
def legal():
    return render_template('legal.html')


@app.route('/backyard-mechanic')
def backyard_mechanic():
    return render_template('backyard-mechanic.html')


@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html')


@app.route('/api/submissions', methods=['GET'])
@login_required
def get_submissions():
    submissions = load_submissions()
    return jsonify(submissions)


@app.route('/api/submissions/<submission_id>', methods=['GET'])
@login_required
def get_submission(submission_id):
    submissions = load_submissions()
    sub = next((s for s in submissions if s['id'] == submission_id), None)
    if sub is None:
        return jsonify({'error': 'Not found'}), 404
    return jsonify(sub)


@app.route('/api/submissions', methods=['POST'])
def create_submission():
    data = request.form
    files = request.files.getlist('images')

    required = ['firstName', 'lastName', 'phone', 'vehicleType', 'vehicleModel', 'budget', 'description']
    for field in required:
        if not data.get(field, '').strip():
            return jsonify({'error': f'{field} is required'}), 400

    saved_images = []
    for file in files:
        if file and file.filename and allowed_file(file.filename):
            ext = file.filename.rsplit('.', 1)[1].lower()
            filename = f"{uuid.uuid4().hex}.{ext}"
            filepath = os.path.join(UPLOAD_FOLDER, filename)
            file.save(filepath)
            saved_images.append(f"/static/uploads/{filename}")

    submission = {
        'id': uuid.uuid4().hex[:12],
        'firstName': data['firstName'].strip(),
        'lastName': data['lastName'].strip(),
        'phone': data['phone'].strip(),
        'vehicleType': data['vehicleType'],
        'vehicleModel': data['vehicleModel'].strip(),
        'budget': data['budget'].strip(),
        'description': data['description'].strip(),
        'images': saved_images,
        'status': 'pending',
        'createdAt': datetime.datetime.utcnow().isoformat() + 'Z'
    }

    submissions = load_submissions()
    submissions.insert(0, submission)
    save_submissions(submissions)

    return jsonify({'success': True, 'submission': submission}), 201


@app.route('/api/submissions/<submission_id>/status', methods=['PATCH'])
@login_required
def update_status(submission_id):
    data = request.get_json()
    new_status = data.get('status')
    if new_status not in ('pending', 'accepted', 'declined'):
        return jsonify({'error': 'Invalid status'}), 400

    submissions = load_submissions()
    for sub in submissions:
        if sub['id'] == submission_id:
            sub['status'] = new_status
            save_submissions(submissions)
            return jsonify({'success': True, 'submission': sub})

    return jsonify({'error': 'Not found'}), 404


@app.route('/api/submissions/<submission_id>', methods=['DELETE'])
@login_required
def delete_submission(submission_id):
    submissions = load_submissions()
    sub = next((s for s in submissions if s['id'] == submission_id), None)
    if sub is None:
        return jsonify({'error': 'Not found'}), 404

    for img_path in sub.get('images', []):
        filename = img_path.split('/')[-1]
        filepath = os.path.join(UPLOAD_FOLDER, filename)
        if os.path.exists(filepath):
            os.remove(filepath)

    submissions = [s for s in submissions if s['id'] != submission_id]
    save_submissions(submissions)

    return jsonify({'success': True})


@app.route('/static/uploads/<filename>')
def uploaded_file(filename):
    return send_from_directory(UPLOAD_FOLDER, filename)


if __name__ == '__main__':
    debug = os.environ.get('FLASK_DEBUG', '0') == '1'
    print(" Mad Motor Works server starting...")
    print(" Open http://127.0.0.1:5000 in your browser")
    app.run(host='0.0.0.0', port=5000, debug=debug)
