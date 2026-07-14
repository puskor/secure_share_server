import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import { MongoClient, ServerApiVersion } from "mongodb";

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT) || 5001;

const mongoURI = process.env.MONGODB_URI;

if (!mongoURI) {
  throw new Error("❌ MONGODB_URI is not defined in .env");
}

const client = new MongoClient(mongoURI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function startServer() {
  try {
    // Connect MongoDB
    await client.connect();
    console.log("✅ Connected to MongoDB");

    // Database
    const db = client.db("secure_share");

    // Collections
    const postDataCollection = db.collection("postdata");

    // Home Route
    app.get("/", (_req: Request, res: Response) => {
      res.send("🚀 Secure Share Server is Running...");
    });

    // Get All Posts
    app.get("/api/posts", async (_req: Request, res: Response) => {
      try {
        const posts = await postDataCollection.find().toArray();
        res.status(200).json(posts);
      } catch (error) {
        console.error(error);
        res.status(500).json({
          success: false,
          message: "Failed to fetch posts",
        });
      }
    });

    // Create Post
    app.post("/api/posts", async (req: Request, res: Response) => {
      try {
        const result = await postDataCollection.insertOne(req.body);

        res.status(201).json({
          success: true,
          insertedId: result.insertedId,
        });
      } catch (error) {
        console.error(error);
        res.status(500).json({
          success: false,
          message: "Failed to create post",
        });
      }
    });

    // Ping MongoDB
    await db.command({ ping: 1 });
    console.log("✅ MongoDB Ping Successful");

    // Start Server
    app.listen(PORT, () => {
      console.log(`🚀 Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("❌ Server Error:", error);
    process.exit(1);
  }
}

startServer();