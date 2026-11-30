import Recovery from "../models/Recovery.js";

export const getRecoveries = catchAsync(async (req, res, next) => {
  const businessId = req.user.business || req.params.businessId;

  await expirePastDueRecoveries(businessId);

  const recoveries = await Recovery.find({ business: businessId }).sort({
    createdAt: -1,
  });

  res.status(200).json({
    success: true,
    data: recoveries,
  });
});
