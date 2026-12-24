
import express from "express";
import { toFile } from "@imagekit/nodejs";
import imagekit from "../config/imagekit.js";
import { authenticate } from "../middleware/auth.middleware.js";


const router = express.Router();
router.post("/product-image", authenticate, async (req, res) => {
  try {
    const { image } = req.body;

    if (!image || !image.startsWith("data:image/")) {
      return res.status(400).json({
        success: false,
        message: "Valid image is required",
      });
    }

    const matches = image.match(
      /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/
    );

    if (!matches) {
      return res.status(400).json({
        success: false,
        message: "Only JPEG, PNG and WebP images are supported",
      });
    }

    const extension = matches[1] === "jpeg" ? "jpg" : matches[1];
    const buffer = Buffer.from(matches[2], "base64");

    if (!buffer.length || buffer.length > 7 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: "Image must be smaller than 7 MB",
      });
    }

    const fileName = `product-${Date.now()}.${extension}`;

    const uploaded = await imagekit.files.upload({
      file: await toFile(buffer, fileName),
      fileName,
      folder: "/dlumebiz/products",
      useUniqueFileName: true,
    });

    return res.json({
      success: true,
      image: {
        url: uploaded.url,
        public_id: uploaded.fileId,
      },
    });
  } catch (error) {
    console.error("ImageKit upload error:", error);

    return res.status(500).json({
      success: false,
      message: "Image upload failed",
    });
  }
});

export default router;
