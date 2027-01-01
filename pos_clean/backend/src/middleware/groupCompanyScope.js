import mongoose from "mongoose";

// Lets a group admin READ one of their companies through your existing controllers.
// Use after your auth middleware.
export default async function groupCompanyScope(req, res, next) {
  try {
    if (req.user.role !== "GROUP_ADMIN") return next();
    const { company_id } = req.query;
    if (req.method !== "GET" || !mongoose.isValidObjectId(company_id)) {
      return res.status(403).json({ message: "Not allowed" });
    }
    // Replace "GroupAdminCompany" with your mapping model
    const allowed = await mongoose.model("GroupAdminCompany").exists({
      group_admin_id: req.user._id,
      company_id,
      is_active: true,
    });
    if (!allowed) return res.status(403).json({ message: "Company not in your group" });
    req.user.company_id = new mongoose.Types.ObjectId(company_id);
    next();
  } catch (err) {
    next(err);
  }
}