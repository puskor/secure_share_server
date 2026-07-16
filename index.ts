import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import { MongoClient, ObjectId, ServerApiVersion } from "mongodb";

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
    const usersCollection = db.collection("user");

    // Home Route
    app.get("/", (_req: Request, res: Response) => {
      res.send("🚀 Secure Share Server is Running...");
    });

    // ==========================================
    // ১. MY POSTS: নির্দিষ্ট ইউজারের সকল নিজস্ব পোস্ট নিয়ে আসা
    // ==========================================
    app.get("/api/posts/my-posts", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId } = req.query;
        if (!userId) {
          return res.status(400).json({ success: false, message: "userId is required" });
        }

        const usersPosts = await postDataCollection
          .find({ postManId: userId as string })
          .sort({ createdAt: -1 })
          .toArray();

        return res.status(200).json({
          success: true,
          data: usersPosts
        });
      } catch (error: any) {
        console.error("Error fetching user posts:", error);
        return res.status(500).json({
          success: false,
          message: "Server error while fetching user posts",
          error: error.message
        });
      }
    });

    // Get All Posts (পাবলিক, ফ্রেন্ড বা প্রাইভেট ফিল্টার এবং ইউজার জয়েন)
    app.get("/api/posts", async (req: Request, res: Response): Promise<any> => {
      try {
        const visibilityQuery = req.query.visibility || 'public';

        const postsWithUsers = await postDataCollection.aggregate([
          { $match: { visibility: visibilityQuery } },
          { $sort: { createdAt: -1 } },
          {
            $lookup: {
              from: "user",
              let: { post_user_id: "$postManId" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $or: [
                        { $eq: ["$_id", { $toObjectId: "$$post_user_id" }] },
                        { $eq: ["$_id", "$$post_user_id"] }
                      ]
                    }
                  }
                },
                { $project: { name: 1, image: 1 } }
              ],
              as: "authorDetails"
            }
          },
          {
            $unwind: {
              path: "$authorDetails",
              preserveNullAndEmptyArrays: true
            }
          }
        ]).toArray();

        return res.status(200).json({
          success: true,
          data: postsWithUsers
        });
      } catch (error: any) {
        console.error("Failed to fetch posts with user details:", error);
        return res.status(500).json({
          success: false,
          message: "Failed to fetch posts",
          error: error.message
        });
      }
    });

    // Create Post
    app.post("/api/posts", async (req: Request, res: Response): Promise<any> => {
      try {
        const result = await postDataCollection.insertOne(req.body);
        return res.status(201).json({
          success: true,
          insertedId: result.insertedId,
        });
      } catch (error) {
        console.error(error);
        return res.status(500).json({
          success: false,
          message: "Failed to create post",
        });
      }
    });

    // Get Friends Posts
    app.get("/api/posts/friends", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId } = req.query;

        if (!userId) {
          return res.status(400).json({ success: false, message: "userId is required to fetch friend posts!" });
        }

        // 🌟 Fix: query object typecast as any to support both ObjectId and string
        const userQuery = (ObjectId.isValid(userId as string)
          ? { _id: new ObjectId(userId as string) }
          : { _id: userId as string }) as any;

        const currentUser = await usersCollection.findOne(userQuery);

        if (!currentUser) {
          return res.status(404).json({ success: false, message: "User not found!" });
        }

        const friendIds = currentUser.friends || [];

        if (friendIds.length === 0) {
          return res.status(200).json({
            success: true,
            data: [],
            message: "You have no friends yet!"
          });
        }

        const friendPostsWithUsers = await postDataCollection.aggregate([
          {
            $match: {
              postManId: { $in: friendIds },
              visibility: { $in: ["friend"] }
            }
          },
          { $sort: { createdAt: -1 } },
          {
            $lookup: {
              from: "user",
              let: { post_user_id: "$postManId" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $or: [
                        { $eq: ["$_id", { $toObjectId: "$$post_user_id" }] },
                        { $eq: ["$_id", "$$post_user_id"] }
                      ]
                    }
                  }
                },
                { $project: { name: 1, image: 1 } }
              ],
              as: "authorDetails"
            }
          },
          {
            $unwind: {
              path: "$authorDetails",
              preserveNullAndEmptyArrays: true
            }
          }
        ]).toArray();

        return res.status(200).json({
          success: true,
          data: friendPostsWithUsers
        });

      } catch (error: any) {
        console.error("Error fetching friend posts:", error);
        return res.status(500).json({
          success: false,
          message: "Server Error",
          error: error.message
        });
      }
    });

    // ==========================================
    // ২. ADD FRIEND TAB: যারা ফ্রেন্ডও না, আবার কোনো রিকোয়েস্ট আদান-প্রদানও হয়নি
    // ==========================================
    app.get("/api/users/unfriends", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId } = req.query;
        if (!userId) return res.status(400).json({ success: false, message: "userId is required" });

        // 🌟 Fix: query object typecast as any
        const userQuery = (ObjectId.isValid(userId as string)
          ? { _id: new ObjectId(userId as string) }
          : { _id: userId as string }) as any;

        const currentUser = await usersCollection.findOne(userQuery);

        if (!currentUser) return res.status(404).json({ success: false, message: "User not found" });

        const friendIds = currentUser.friends || [];
        const sentRequests = currentUser.sentRequests || [];

        const excludedIds = [
          new ObjectId(userId as string),
          userId as string,
          ...friendIds,
          ...sentRequests
        ];

        // 🌟 Fix: Typecasted array mapping to prevent 'Condition<ObjectId>' errors
        const finalExcludedIds = excludedIds.map(id => 
          typeof id === 'string' && ObjectId.isValid(id) ? new ObjectId(id) : id
        ) as any[];

        const unfriendedUsers = await usersCollection.find({
          _id: { $nin: finalExcludedIds }
        }).project({ name: 1, image: 1 }).toArray();

        return res.status(200).json({ success: true, data: unfriendedUsers });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // ==========================================
    // ৩. Follow / Send Friend Request API
    // ==========================================
    app.post("/api/user/follow", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId, friendId } = req.body;

        if (!userId || !friendId) return res.status(400).json({ success: false, message: "IDs required" });

        // 🌟 Fix: query object typecast as any
        const userQuery = (ObjectId.isValid(userId)
          ? { _id: new ObjectId(userId) }
          : { _id: userId }) as any;

        await usersCollection.updateOne(
          userQuery,
          { $addToSet: { sentRequests: friendId } }
        );

        return res.status(200).json({ success: true, message: "Friend request sent successfully!" });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // ==========================================
    // ৪. My Requests Tab: অন্য কেউ আমাকে রিকোয়েস্ট পাঠিয়েছে (পেন্ডিং)
    // ==========================================
    app.get("/api/users/requests", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId } = req.query;
        if (!userId) return res.status(400).json({ success: false, message: "userId is required" });

        // 🌟 Fix: target object fields for array checking defined clearly
        const incomingRequests = await usersCollection.find({
          sentRequests: { $in: [userId as string, new ObjectId(userId as string)] } as any
        }).project({ name: 1, image: 1 }).toArray();

        return res.status(200).json({ success: true, data: incomingRequests });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // ==========================================
    // ৫. Accept Friend Request API
    // ==========================================
    app.post("/api/user/accept-friend", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId, friendId } = req.body;

        const friendQuery = (ObjectId.isValid(friendId) ? { _id: new ObjectId(friendId) } : { _id: friendId }) as any;
        const userQuery = (ObjectId.isValid(userId) ? { _id: new ObjectId(userId) } : { _id: userId }) as any;

        // ১. রিকোয়েস্ট পাঠানো ইউজারের sentRequests থেকে আমার আইডি বাতিল করা
        await usersCollection.updateOne(friendQuery, { $pull: { sentRequests: userId } } as any);

        // ২. আমার ফ্রেন্ডলিস্টে তাকে যুক্ত করা
        await usersCollection.updateOne(userQuery, { $addToSet: { friends: friendId } } as any);

        // ৩. তার ফ্রেন্ডলিস্টে আমাকে যুক্ত করা
        await usersCollection.updateOne(friendQuery, { $addToSet: { friends: userId } } as any);

        return res.status(200).json({ success: true, message: "Friend request accepted!" });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // ==========================================
    // ৬. My Friends Tab: কানেক্টেড বন্ধুদের তালিকা
    // ==========================================
    app.get("/api/users/friends", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId } = req.query;
        if (!userId) return res.status(400).json({ success: false, message: "userId is required" });

        const userQuery = (ObjectId.isValid(userId as string)
          ? { _id: new ObjectId(userId as string) }
          : { _id: userId as string }) as any;

        const currentUser = await usersCollection.findOne(userQuery);

        if (!currentUser) return res.status(404).json({ success: false, message: "User not found" });

        const friendIds = currentUser.friends || [];
        const objectFriendIds = friendIds.map((id: string) => ObjectId.isValid(id) ? new ObjectId(id) : id);

        const friendsList = await usersCollection.find({
          $or: [
            { _id: { $in: objectFriendIds } },
            { _id: { $in: friendIds } }
          ] as any[]
        }).project({ name: 1, image: 1 }).toArray();

        return res.status(200).json({ success: true, data: friendsList });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // ==========================================
    // ৭. Unfriend API
    // ==========================================
    app.post("/api/user/unfriend", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId, friendId } = req.body;

        const userQuery = (ObjectId.isValid(userId) ? { _id: new ObjectId(userId) } : { _id: userId }) as any;
        const friendQuery = (ObjectId.isValid(friendId) ? { _id: new ObjectId(friendId) } : { _id: friendId }) as any;

        await usersCollection.updateOne(userQuery, { $pull: { friends: friendId } } as any);
        await usersCollection.updateOne(friendQuery, { $pull: { friends: userId } } as any);

        return res.status(200).json({ success: true, message: "Unfriended successfully!" });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // Old Add Friend API
    app.post("/api/user/add-friend", async (req: Request, res: Response): Promise<any> => {
      try {
        const { userId, friendId } = req.body;
        if (!userId || !friendId) return res.status(400).json({ success: false, message: "Both IDs required!" });
        if (userId === friendId) return res.status(400).json({ success: false, message: "Cannot add yourself!" });

        const userQuery = (ObjectId.isValid(userId) ? { _id: new ObjectId(userId) } : { _id: userId }) as any;
        const friendQuery = (ObjectId.isValid(friendId) ? { _id: new ObjectId(friendId) } : { _id: friendId }) as any;

        await usersCollection.updateOne(userQuery, { $addToSet: { friends: friendId } } as any);
        await usersCollection.updateOne(friendQuery, { $addToSet: { friends: userId } } as any);

        return res.status(200).json({ success: true, message: "Successfully added to friend list!" });
      } catch (error: any) {
        return res.status(500).json({ success: false, error: error.message });
      }
    });

    // ==========================================
    // 🔐 VERIFY PRIVATE POST PASSCODE: প্রাইভেট পোস্টের পাসকোড ভেরিফিকেশন
    // ==========================================
    app.post("/api/posts/verify-private", async (req: Request, res: Response): Promise<any> => {
      try {
        const { postId, passcode } = req.body;

        if (!postId || !passcode) {
          return res.status(400).json({ success: false, message: "Post ID and Passcode are required!" });
        }

        // 🌟 Fix: query object typecast as any to satisfy compiler criteria
        const query = (ObjectId.isValid(postId)
          ? { _id: new ObjectId(postId as string) }
          : { _id: postId as string }) as any;

        const post = await postDataCollection.findOne(query);

        if (!post) {
          return res.status(404).json({ success: false, message: "Post not found!" });
        }

        if (post.passcode !== passcode) {
          return res.status(401).json({ success: false, message: "Incorrect Passcode! Access Denied." });
        }

        return res.status(200).json({
          success: true,
          message: "Decryption successful!",
          data: post
        });

      } catch (error: any) {
        console.error("Error verifying private passcode:", error);
        return res.status(500).json({
          success: false,
          message: "Server error during decryption",
          error: error.message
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

  } catch (err) {
    console.error("❌ Failed to start server:", err);
    process.exit(1);
  }
}

startServer();