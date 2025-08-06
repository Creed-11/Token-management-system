// index.ts
import express from "express";
import { PrismaClient } from "@prisma/client";

const app = express();
const prisma = new PrismaClient();
const port = 3000;

app.use(express.json());

// --- API Endpoints ---

// Create a new user with an initial token balance
app.post("/users", async (req, res) => {
  const { username, initialBalance } = req.body;
  if (!username || typeof initialBalance !== "number" || initialBalance < 0) {
    return res
      .status(400)
      .json({ error: "Invalid username or initial balance." });
  }
  try {
    const user = await prisma.user.create({
      data: {
        username,
        tokens: {
          create: { balance: initialBalance },
        },
      },
      include: {
        tokens: true, // Include the token data in the response
      },
    });
    res.status(201).json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "User could not be created." });
  }
});

// Get a user's token balance by their username
app.get("/users/:username/balance", async (req, res) => {
  const { username } = req.params;
  try {
    const user = await prisma.user.findUnique({
      where: { username },
      include: { tokens: true },
    });
    if (!user) {
      return res.status(404).json({ error: "User not found." });
    }
    const totalBalance = user.tokens.reduce(
      (sum, token) => sum + token.balance,
      0
    );
    res.json({ username: user.username, balance: totalBalance });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Could not fetch user balance." });
  }
});

// Transfer tokens between two users (Atomic transaction)
app.post("/transfers", async (req, res) => {
  const { fromUsername, toUsername, amount } = req.body;

  // Basic validation
  if (
    !fromUsername ||
    !toUsername ||
    typeof amount !== "number" ||
    amount <= 0
  ) {
    return res.status(400).json({ error: "Invalid transfer details." });
  }

  if(fromUsername === toUsername){
    return res.status(400).json({ error: "Cannot transfer to the same user." });
  }

  try {
    // Prisma's $transaction ensures all operations are atomic.
    await prisma.$transaction(async (tx) => {
      // Find the sender and their token
      const sender = await tx.user.findUnique({
        where: { username: fromUsername },
        include: { tokens: true },
      });
      if (!sender || sender.tokens[0].balance < amount) {
        throw new Error("Sender not found or insufficient funds.");
      }

      // Find the receiver
      const receiver = await tx.user.findUnique({
        where: { username: toUsername },
        include: { tokens: true },
      });
      if (!receiver) {
        throw new Error("Receiver not found.");
      }

      // Update sender's balance
      await tx.token.update({
        where: { id: sender.tokens[0].id },
        data: { balance: { decrement: amount } },
      });

      // Update receiver's balance
      await tx.token.update({
        where: { id: receiver.tokens[0].id },
        data: { balance: { increment: amount } },
      });

      // Create a transaction record
      await tx.transaction.create({
        data: {
          fromId: sender.id,
          toId: receiver.id,
          amount,
        },
      });
    });

    res.status(200).json({ message: "Transfer successful." });
  } catch (error: any) {
    console.error(error);
    res.status(400).json({ error: error.message || "Transfer failed." });
  }
});

app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});
