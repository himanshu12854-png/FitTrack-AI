import mongoose, { Schema, Document, Model } from 'mongoose';

export type UserRole = 'user' | 'admin' | 'superadmin';

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  username?: string;
  email: string;
  role: UserRole;
  firebaseUid?: string;
  password?: string;
  securityQuestion?: string;
  securityAnswer?: string;
  image?: string;
  emailVerified?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
    },
    username: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['user', 'admin', 'superadmin'],
      default: 'user',
    },
    firebaseUid: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    password: {
      type: String,
    },
    securityQuestion: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    securityAnswer: {
      // bcrypt hash of the normalized (lowercased, whitespace-collapsed) answer
      type: String,
    },
    image: {
      type: String,
    },
    emailVerified: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

if (
  mongoose.models.User &&
  (!mongoose.models.User.schema.path('username') || !mongoose.models.User.schema.path('role'))
) {
  delete mongoose.models.User;
}

const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>('User', UserSchema);

export default User;
