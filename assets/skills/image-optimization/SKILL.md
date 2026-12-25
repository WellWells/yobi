---
name: image-optimization
description: Compress, resize or convert an attached image locally in Yobi using /image. Operates on the selected original without a model.
disable-model-invocation: true
metadata:
  author: Yobi
  version: "1"
---

# Image optimization

Yobi handles these commands locally before routing a message to a model. Attach an image or reply to a specific image. Use the same original when trying another setting.

- `/image` shows the available compression presets.
- `/image compress` optimizes without resizing.
- `/image compress max` uses WebP at quality 60 and limits the longest side to 1600 pixels.
- `/image compress 500KB` requests a maximum size of 500,000 bytes.
- `/image resize 1200x800` fits within the given dimensions without cropping or enlarging.
- `/image convert webp` converts an image. `/image formats` lists output encoders.

OUTPUT RULES (critical):

Keep the original intact. Report the actual dimensions and file size. When a size limit cannot be met, ask before shrinking the dimensions. Deliver bot results as files.
