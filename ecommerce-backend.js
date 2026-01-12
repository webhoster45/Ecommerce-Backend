const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 3500;
const JWT_SECRET = 'secretkey';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// JSON file helpers
const getPath = (file) => path.join(__dirname, file);

async function readJSON(file) {
  try {
    const data = await fs.readFile(getPath(file), 'utf8');
    return JSON.parse(data || '[]');
  } catch (err) {
    if (err.code === 'ENOENT') {
      await fs.writeFile(getPath(file), '[]');
      return [];
    }
    throw err;
  }
}

async function writeJSON(file, data) {
  await fs.writeFile(getPath(file), JSON.stringify(data, null, 2));
}

// JWT middleware
function verifyJWT(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) return res.status(401).json({ message: 'No token provided' });

  const token = authHeader.split(' ')[1];
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).json({ message: 'Invalid token' });
    req.user = decoded.user;
    next();
  });
}

// ===================== ROUTES ===================== //

// LOGIN - returns JWT (mock)
app.post('/login', (req, res) => {
  const { userId, name } = req.body; // assume frontend sends userId
  if (!userId || !name) return res.status(400).json({ message: 'Missing info' });

  const token = jwt.sign({ user: { userId, name } }, JWT_SECRET, { expiresIn: '1h' });
  res.json({ token });
});

// GET PRODUCTS
app.get('/products', async (req, res) => {
  const products = await readJSON('products.json');
  res.json(products);
});

// ADD TO CART
app.post('/cart/add', verifyJWT, async (req, res) => {
  const userId = req.user.userId;
  const { productId, quantity } = req.body;

  const products = await readJSON('products.json');
  const carts = await readJSON('carts.json');

  const product = products.find(p => p.id === productId);
  if (!product) return res.json({ message: 'Product not found' });

  let cart = carts.find(c => c.userId === userId);
  if (!cart) {
    cart = { id: Date.now(), userId, items: [] };
    carts.push(cart);
  }

  const item = cart.items.find(i => i.productId === productId);
  if (item) {
    item.quantity += quantity;
  } else {
    cart.items.push({ productId, quantity });
  }

  await writeJSON('carts.json', carts);
  res.json({ message: 'Added to cart' });
});

// VIEW CART
app.get('/cart', verifyJWT, async (req, res) => {
  const userId = req.user.userId;
  const carts = await readJSON('carts.json');
  const cart = carts.find(c => c.userId === userId);
  res.json(cart || { items: [] });
});

// CHECKOUT - CREATE ORDER
app.post('/checkout', verifyJWT, async (req, res) => {
  const userId = req.user.userId;
  const carts = await readJSON('carts.json');
  const products = await readJSON('products.json');
  const orders = await readJSON('orders.json');

  const cart = carts.find(c => c.userId === userId);
  if (!cart || cart.items.length === 0) return res.json({ message: 'Cart empty' });

  let total = 0;
  for (const item of cart.items) {
    const product = products.find(p => p.id === item.productId);
    if (!product) return res.json({ message: 'Invalid product' });
    total += product.price * item.quantity;
  }

  orders.push({
    orderId: Date.now(),
    userId,
    items: cart.items,
    total,
    status: 'pending',
    paymentStatus: 'unpaid'
  });

  cart.items = [];
  await writeJSON('orders.json', orders);
  await writeJSON('carts.json', carts);

  res.json({ message: 'Order created', total });
});

// PAY - REDUCE STOCK
app.post('/pay/:orderId', verifyJWT, async (req, res) => {
  const userId = req.user.userId;
  const orderId = Number(req.params.orderId);

  const orders = await readJSON('orders.json');
  const products = await readJSON('products.json');

  const order = orders.find(o => o.orderId === orderId && o.userId === userId);
  if (!order) return res.json({ message: 'Order not found' });
  if (order.paymentStatus === 'paid') return res.json({ message: 'Already paid' });

  for (const item of order.items) {
    const product = products.find(p => p.id === item.productId);
    if (product.stock < item.quantity)
      return res.json({ message: 'Insufficient stock' });
    product.stock -= item.quantity;
  }

  order.paymentStatus = 'paid';
  order.status = 'completed';

  await writeJSON('products.json', products);
  await writeJSON('orders.json', orders);

  res.json({ message: 'Payment successful' });
});

// START SERVER
app.listen(PORT, () => {
  console.log(`E-commerce backend running on port ${PORT}`);
});