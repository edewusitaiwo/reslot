import User from "../models/User.js";
import generateToken from "../utils/generateToken.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../utils/AppError.js";

export const registerUser = catchAsync(async (req, res, next) => {
  const { name, email, password, role } = req.body;

  const userExists = await User.findOne({ email });
  if (userExists) {
    return next(new AppError("User with this email already exists", 400));
  }

  const user = await User.create({
    name,
    email,
    password,
    role: role || "admin",
  });

  if (!user) {
    return next(new AppError("Invalid user data provided", 400));
  }

  const token = generateToken(user._id);

  res.status(201).json({
    success: true,
    token,
    data: {
      user,
    },
  });
});

export const loginUser = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return next(new AppError("Please provide both email and password", 400));
  }

  const user = await User.findOne({ email }).select("+password");

  if (!user || !(await user.matchPassword(password))) {
    return next(new AppError("Invalid email or password", 401));
  }

  const token = generateToken(user._id);

  res.status(200).json({
    success: true,
    token,
    data: {
      user,
    },
  });
});
