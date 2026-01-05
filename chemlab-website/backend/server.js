const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({limit: '5mb'}));

const ROOT = path.resolve(__dirname, '..');
const SITE_DIR = path.join(ROOT, '.'); // serves from the chemlab-website root
const DATA_DIR = path.join(__dirname, 'data');
if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

const ITEMS_FILE = path.join(DATA_DIR, 'items.json');
const CART_FILE = path.join(DATA_DIR, 'cart.json');
const PAGES_DIR = path.join(DATA_DIR, 'saved_pages');
if(!fs.existsSync(PAGES_DIR)) fs.mkdirSync(PAGES_DIR);

// Helper to read/write JSON files
function readJSON(file, fallback){ try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch(e){ return fallback; } }
function writeJSON(file, data){ fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

// Provide static site files
app.use(express.static(SITE_DIR));

// Initialize items if not present
if(!fs.existsSync(ITEMS_FILE)){
  const defaultItems = [
    {id:'beakers', name:'Beakers', price:5.00, image: '/assets/images/beakers.svg'},
    {id:'pipettes', name:'Pipettes', price:2.50, image: '/assets/images/pipettes.svg'},
    {id:'gloves', name:'Gloves', price:1.00, image: '/assets/images/gloves.svg'},
    {id:'goggles', name:'Safety Goggles', price:8.00, image: '/assets/images/goggles.svg'}
  ];
  writeJSON(ITEMS_FILE, defaultItems);
}

// Initialize empty cart
if(!fs.existsSync(CART_FILE)) writeJSON(CART_FILE, {});

// API endpoints
app.get('/api/items', (req, res) => {
  res.json(readJSON(ITEMS_FILE, []));
});

app.get('/api/cart', (req, res) => {
  res.json(readJSON(CART_FILE, {}));
});

app.post('/api/cart/add', (req, res) => {
  const {id, name, price, qty = 1} = req.body;
  if(!id || !name || typeof price === 'undefined') return res.status(400).json({error:'id,name,price required'});
  const cart = readJSON(CART_FILE, {});
  if(!cart[id]) cart[id] = {id,name,price,qty:0};
  cart[id].qty = (cart[id].qty || 0) + qty;
  writeJSON(CART_FILE, cart);
  res.json({ok:true, cart});
});

app.post('/api/cart/clear', (req, res) => { writeJSON(CART_FILE, {}); res.json({ok:true}); });

app.post('/api/save-page', (req, res) => {
  const {path: pagePath = 'page.html', html} = req.body;
  if(!html) return res.status(400).json({error: 'html required'});
  const filename = pagePath.replace(/[^a-z0-9_\-\.]/gi, '_');
  const out = path.join(PAGES_DIR, filename);
  fs.writeFileSync(out, html, 'utf8');
  res.json({ok:true, saved: out});
});

// start
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`ChemLab backend running on http://localhost:${PORT}`));
