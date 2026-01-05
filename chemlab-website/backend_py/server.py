from flask import Flask, jsonify, send_from_directory, request
from flask_cors import CORS
import os, json
from pathlib import Path
import jwt
import datetime
import stripe

BASE = Path(__file__).resolve().parents[1]
DATA_DIR = Path(__file__).resolve().parent / 'data'
DATA_DIR.mkdir(exist_ok=True)
ITEMS_FILE = DATA_DIR / 'items.json'
CART_FILE = DATA_DIR / 'cart.json'
BOOKINGS_FILE = DATA_DIR / 'bookings.json'
NEWS_FILE = DATA_DIR / 'newsletter.json'
PAGES_DIR = DATA_DIR / 'saved_pages'
PAGES_DIR.mkdir(exist_ok=True)
if not BOOKINGS_FILE.exists():
    BOOKINGS_FILE.write_text(json.dumps([]))
if not NEWS_FILE.exists():
    NEWS_FILE.write_text(json.dumps([]))

# Initialize items if missing
if not ITEMS_FILE.exists():
    default_items = [
        {"id":"beakers","name":"Beakers","price":5.00,"image":"/assets/images/beakers.svg"},
        {"id":"pipettes","name":"Pipettes","price":2.50,"image":"/assets/images/pipettes.svg"},
        {"id":"gloves","name":"Gloves","price":1.00,"image":"/assets/images/gloves.svg"},
        {"id":"goggles","name":"Safety Goggles","price":8.00,"image":"/assets/images/goggles.svg"}
    ]
    ITEMS_FILE.write_text(json.dumps(default_items, indent=2))

if not CART_FILE.exists():
    CART_FILE.write_text(json.dumps({}))

app = Flask(__name__, static_folder=str(BASE), static_url_path='')
CORS(app)

# Config
app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get('DATABASE_URL', 'sqlite:///' + str(DATA_DIR / 'chemlab.db'))
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'dev-secret-change-me')
stripe.api_key = os.environ.get('STRIPE_SECRET', '')

from .models import db, User, Item, Order
from flask_migrate import Migrate

db.init_app(app)
migrate = Migrate(app, db)

with app.app_context():
    db.create_all()
    # ensure items are present in DB
    if Item.query.count() == 0:
        items = json.loads(ITEMS_FILE.read_text())
        for it in items:
            db.session.add(Item(id=it['id'], name=it['name'], price=it['price'], image=it.get('image')))
        db.session.commit()

# Static files - site root
@app.route('/')
def index():
    return send_from_directory(str(BASE), 'index.html')

@app.route('/<path:filename>')
def site_files(filename):
    return send_from_directory(str(BASE), filename)

# API routes
@app.route('/api/items', methods=['GET'])
def get_items():
    # return items from DB
    items = Item.query.all()
    return jsonify([{'id':i.id,'name':i.name,'price':i.price,'image':i.image} for i in items])

@app.route('/api/health', methods=['GET'])
def health():
    """Simple health-check used by CI smoke tests and load balancers."""
    return jsonify({'ok': True, 'env': os.environ.get('FLASK_ENV', 'production')}), 200

@app.route('/api/signup', methods=['POST'])
def signup():
    data = request.get_json() or {}
    email = data.get('email')
    password = data.get('password')
    if not email or not password:
        return jsonify({'error':'email,password required'}), 400
    from werkzeug.security import generate_password_hash
    if User.query.filter_by(email=email).first():
        return jsonify({'error':'user exists'}), 400
    u = User(email=email, password_hash=generate_password_hash(password))
    db.session.add(u); db.session.commit()
    return jsonify({'ok':True})

@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json() or {}
    email = data.get('email'); password = data.get('password')
    if not email or not password: return jsonify({'error':'email,password required'}),400
    from werkzeug.security import check_password_hash
    u = User.query.filter_by(email=email).first()
    if not u or not check_password_hash(u.password_hash, password):
        return jsonify({'error':'invalid credentials'}), 401
    # issue JWT
    payload = {
        'sub': u.id,
        'email': u.email,
        'exp': datetime.datetime.utcnow() + datetime.timedelta(hours=12)
    }
    token = jwt.encode(payload, app.config['SECRET_KEY'], algorithm='HS256')
    return jsonify({'ok':True,'token':token})

def require_auth(fn):
    from functools import wraps
    @wraps(fn)
    def wrapper(*args, **kwargs):
        auth = request.headers.get('Authorization', '')
        if auth.startswith('Bearer '):
            token = auth.split(' ',1)[1]
            try:
                data = jwt.decode(token, app.config['SECRET_KEY'], algorithms=['HS256'])
                request.user = User.query.get(data['sub'])
            except Exception:
                return jsonify({'error':'invalid token'}), 401
            return fn(*args, **kwargs)
        return jsonify({'error':'authorization required'}), 401
    return wrapper

@app.route('/api/cart', methods=['GET'])
def get_cart():
    return jsonify(json.loads(CART_FILE.read_text()))

@app.route('/api/cart/add', methods=['POST'])
def add_cart():
    data = request.get_json() or {}
    id = data.get('id')
    name = data.get('name')
    price = data.get('price')
    qty = int(data.get('qty', 1))
    if not id or name is None or price is None:
        return jsonify({'error':'id,name,price required'}), 400
    cart = json.loads(CART_FILE.read_text())
    if id not in cart:
        cart[id] = {'id':id,'name':name,'price':price,'qty':0}
    cart[id]['qty'] = cart[id].get('qty',0) + qty
    CART_FILE.write_text(json.dumps(cart, indent=2))
    return jsonify({'ok':True, 'cart':cart})

@app.route('/api/cart/clear', methods=['POST'])
def clear_cart():
    CART_FILE.write_text(json.dumps({}))
    return jsonify({'ok':True})

@app.route('/api/create-checkout-session', methods=['POST'])
def create_checkout():
    data = request.get_json() or {}
    items = data.get('items', [])
    if not items:
        return jsonify({'error':'items required'}),400
    line_items = []
    for it in items:
        name = it.get('name')
        price = int(float(it.get('price',0)) * 100)
        qty = int(it.get('qty',1))
        line_items.append({'price_data':{'currency':'usd','product_data':{'name':name},'unit_amount':price},'quantity':qty})
    try:
        if not stripe.api_key:
            return jsonify({'error':'Stripe secret not configured'}), 500
        session = stripe.checkout.Session.create(
            payment_method_types=['card'],
            mode='payment',
            line_items=line_items,
            success_url=os.environ.get('SUCCESS_URL','http://localhost:8080') + '?checkout=success',
            cancel_url=os.environ.get('CANCEL_URL','http://localhost:8080') + '?checkout=cancel'
        )
        return jsonify({'url': session.url})
    except Exception as e:
        return jsonify({'error':str(e)}), 500

@app.route('/api/webhook', methods=['POST'])
def stripe_webhook():
    # optional Stripe webhook handler - requires STRIPE_WEBHOOK_SECRET in env
    payload = request.data
    sig_header = request.headers.get('Stripe-Signature')
    webhook_secret = os.environ.get('STRIPE_WEBHOOK_SECRET')
    if not webhook_secret:
        # just return event for debugging if secret not configured
        try:
            ev = json.loads(payload)
            # Here you could handle ev['type']
            return jsonify({'received': ev.get('type')}), 200
        except Exception:
            return jsonify({'error':'invalid payload'}), 400
    try:
        event = stripe.Webhook.construct_event(payload, sig_header, webhook_secret)
        # handle checkout.session.completed etc.
        if event['type'] == 'checkout.session.completed':
            session = event['data']['object']
            # TODO: fulfill order, create Order row
            print('Checkout complete:', session.get('id'))
        return jsonify({'ok':True})
    except Exception as e:
        return jsonify({'error':str(e)}), 400

@app.route('/api/save-page', methods=['POST'])
def save_page():
    data = request.get_json() or {}
    html = data.get('html')
    path = data.get('path','page.html')
    if not html:
        return jsonify({'error':'html required'}), 400
    safe = ''.join(c if c.isalnum() or c in '._-' else '_' for c in path)
    out = PAGES_DIR / safe
    out.write_text(html)
    return jsonify({'ok':True, 'saved': str(out)})


@app.route('/api/bookings', methods=['POST'])
def create_booking():
    data = request.get_json() or {}
    lab = data.get('lab')
    name = data.get('name')
    email = data.get('email')
    date = data.get('date')
    time = data.get('time')
    notes = data.get('notes','')
    if not lab or not name or not email or not date:
        return jsonify({'error':'lab,name,email,date required'}), 400
    bookings = json.loads(BOOKINGS_FILE.read_text())
    entry = {'id': f"bk_{int(datetime.datetime.utcnow().timestamp())}", 'lab': lab, 'name':name, 'email':email, 'date':date, 'time':time, 'notes':notes, 'created': datetime.datetime.utcnow().isoformat()}
    bookings.append(entry)
    BOOKINGS_FILE.write_text(json.dumps(bookings, indent=2))
    return jsonify({'ok':True, 'booking': entry})


@app.route('/api/bookings', methods=['GET'])
def list_bookings():
    bookings = json.loads(BOOKINGS_FILE.read_text())
    return jsonify(bookings)


@app.route('/api/newsletter', methods=['POST'])
def newsletter():
    data = request.get_json() or {}
    email = data.get('email')
    if not email:
        return jsonify({'error':'email required'}), 400
    entries = json.loads(NEWS_FILE.read_text())
    entries.append({'email': email, 'created': datetime.datetime.utcnow().isoformat()})
    NEWS_FILE.write_text(json.dumps(entries, indent=2))
    return jsonify({'ok':True})


if __name__ == '__main__':
    app.run(port=5000, debug=True)
