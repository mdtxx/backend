'use strict';

const mongoose = require('mongoose');
const { Schema } = mongoose;

const attachmentSchema = new Schema(
  {
    url: { type: String, default: '' },
    publicId: { type: String, default: '' },
    resourceType: { type: String, default: '' },
    format: { type: String, default: '' },
    name: { type: String, default: '' },
    bytes: { type: Number, default: 0 },
  },
  { _id: false }
);

const replySchema = new Schema(
  {
    // Author is denormalized as { id, name, email, avatar } for fast reads.
    author: { type: Schema.Types.Mixed, default: null },
    text: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const postSchema = new Schema(
  {
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, default: '' },
    title: { type: String, default: '' },
    kind: { type: String, default: 'post' }, // 'post' | 'note'
    notice: { type: Boolean, default: false },
    attachments: { type: [attachmentSchema], default: [] },
    likes: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    replies: { type: [replySchema], default: [] },
    forwards: { type: Number, default: 0 },
  },
  { timestamps: true }
);

postSchema.virtual('id').get(function () {
  return this._id && this._id.toString();
});

postSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: function (doc, ret) {
    ret.id = ret._id && ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.models.Post || mongoose.model('Post', postSchema);
