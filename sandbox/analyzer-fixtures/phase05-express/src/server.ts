import express from 'express';
const app = express();
app.get('/books', (_, res) => res.json([]));
