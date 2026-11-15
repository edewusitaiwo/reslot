const globalErrorHandler = (err, req, res, next) => {
  err.statusCode = err.statusCode || 500;
  err.status = err.status || "error";

  if (err.code === 11000) {
    const field = Object.keys(err.keyValue)[0];
    err.message = `Duplicate field value entered for '${field}'. Please use another value.`;
    err.statusCode = 400;
    err.status = "fail";
  }

  if (err.name === "ValidationError") {
    const messages = Object.values(err.errors).map((val) => val.message);
    err.message = `Invalid input data. ${messages.join(". ")}`;
    err.statusCode = 400;
    err.status = "fail";
  }

  if (err.name === "CastError") {
    err.message = `Resource not found. Invalid ${err.path}: ${err.value}`;
    err.statusCode = 404;
    err.status = "fail";
  }

  if (process.env.NODE_ENV === "development") {
    res.status(err.statusCode).json({
      success: false,
      status: err.status,
      message: err.message,
      error: err,
      stack: err.stack,
    });
  } else {
    res.status(err.statusCode).json({
      success: false,
      status: err.status,
      message: err.message,
    });
  }
};

export default globalErrorHandler;
