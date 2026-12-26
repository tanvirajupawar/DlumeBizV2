import Company from "../models/company.model.js";

export const requirePurchase = async (req, res, next) => {
  try {
    const company = await Company.findById(req.user.company_id).select("enable_purchase");

    if (!company?.enable_purchase) {
      return res.status(403).json({
        success: false,
        message: "Purchase is not enabled for your company",
      });
    }
    next();
  } catch (error) {
    next(error);
  }
};