import Company from "../models/company.model.js";

// =========================
// BUSINESS CLASSIFICATION
// =========================

const POS_MODES = ["PRODUCT", "CALCULATOR"];

const BUSINESS_TYPES = [
  "RETAIL",
  "GENERAL_STORE",
  "MOBILE",
  "FOOTWEAR",
];

const validateBusinessClassification = (
  posMode,
  businessType
) => {
  if (!POS_MODES.includes(posMode)) {
    return "Invalid POS mode";
  }

  if (posMode === "PRODUCT") {
    if (!BUSINESS_TYPES.includes(businessType)) {
      return "Product POS requires a valid business type";
    }
  }

  if (posMode === "CALCULATOR") {
    if (businessType !== null && businessType !== undefined) {
      return "Calculator POS does not support a business type";
    }
  }

  return null;
};

export const createCompany = async (req, res) => {
  try {
    const {
      name,
      email,
      mobile,
      pos_mode,
      business_type,
      payment_mode,
      plan_duration_months,
      enable_purchase,
    } = req.body;

    // =========================
    // REQUIRED FIELDS
    // =========================

    if (!name || !email || !mobile) {
      return res.status(400).json({
        success: false,
        message: "Name, email and mobile are required",
      });
    }

    // =========================
    // BUSINESS CLASSIFICATION
    // =========================

    const finalPosMode = pos_mode ?? "PRODUCT";
    const finalBusinessType = business_type ?? null;

    const classificationError =
      validateBusinessClassification(
        finalPosMode,
        finalBusinessType
      );

    if (classificationError) {
      return res.status(400).json({
        success: false,
        message: classificationError,
      });
    }

    // =========================
    // SUBSCRIPTION DURATION
    // =========================

    const allowedDurations = [1, 3, 6, 12];

    const duration = Number(plan_duration_months);

    if (!allowedDurations.includes(duration)) {
      return res.status(400).json({
        success: false,
        message:
          "Subscription duration must be 1, 3, 6 or 12 months",
      });
    }

    // =========================
    // CHECK COMPANY EMAIL
    // =========================

    const existingCompany = await Company.findOne({
      email: email.toLowerCase().trim(),
    });

    if (existingCompany) {
      return res.status(409).json({
        success: false,
        message: "Company with this email already exists",
      });
    }

    // =========================
    // CALCULATE EXPIRY
    // =========================

    const subscriptionExpiry = new Date();

    subscriptionExpiry.setMonth(
      subscriptionExpiry.getMonth() + duration
    );

    // =========================
    // CREATE COMPANY
    // =========================

    const company = await Company.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      mobile: mobile.trim(),

      pos_mode: finalPosMode,
      business_type: finalBusinessType,

      payment_mode: payment_mode || "NON_CREDIT",
      enable_purchase: enable_purchase === true,

      plan_duration_months: duration,
      subscription_status: "ACTIVE",
      subscription_expiry: subscriptionExpiry,
    });

    return res.status(201).json({
      success: true,
      message: "Company created successfully",
      data: company,
    });
  } catch (error) {
    console.error("Create company error:", error);

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create company",
      error: error.message,
    });
  }
};


export const getMyCompany = async (req, res) => {
  try {
    const company = await Company.findById(req.user.company_id);

    if (!company) {
      return res.status(404).json({
        success: false,
        message: "Company not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Company fetched successfully",
      data: company,
    });
  } catch (error) {
    console.error("Get company error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch company",
      error: error.message,
    });
  }
};


export const updateMyCompany = async (req, res) => {
  try {
    const {
      name,
      email,
      mobile,
      alt_mobile,
      owner_name,
      owner_mobile,
      owner_email,
      address,
      area,
      city,
      state,
      country,
      pincode,
    gst,
pan,
upi,
logo,
      logo_name,
      letter_name,
      letter_head,
pos_mode,
business_type,
payment_mode,
receipt_size,
      barcode_label_size,
      show_size,
      show_bags_units,
      allow_item_wise_discount,
    } = req.body;

    const company = await Company.findById(req.user.company_id);

    if (!company) {
      return res.status(404).json({
        success: false,
        message: "Company not found",
      });
    }



    // =========================
// PROTECT BUSINESS CLASSIFICATION
// =========================

const isPosModeChanging =
  pos_mode !== undefined &&
  pos_mode !== company.pos_mode;

const isBusinessTypeChanging =
  business_type !== undefined &&
  business_type !== company.business_type;

if (isPosModeChanging || isBusinessTypeChanging) {
  return res.status(403).json({
    success: false,
    message:
      "POS mode and business type cannot be changed from company profile",
  });
}
    // =========================
    // UPDATE BASIC INFORMATION
    // =========================

    if (name !== undefined) company.name = name.trim();

    if (email !== undefined) {
      company.email = email.toLowerCase().trim();
    }

    if (mobile !== undefined) company.mobile = mobile.trim();

    if (alt_mobile !== undefined) company.alt_mobile = alt_mobile.trim();

    // =========================
    // OWNER INFORMATION
    // =========================

    if (owner_name !== undefined) {
      company.owner_name = owner_name.trim();
    }

    if (owner_mobile !== undefined) {
      company.owner_mobile = owner_mobile.trim();
    }

    if (owner_email !== undefined) {
      company.owner_email = owner_email.toLowerCase().trim();
    }

    // =========================
    // ADDRESS
    // =========================

    if (address !== undefined) company.address = address.trim();
    if (area !== undefined) company.area = area.trim();
    if (city !== undefined) company.city = city.trim();
    if (state !== undefined) company.state = state.trim();
    if (country !== undefined) company.country = country.trim();
    if (pincode !== undefined) company.pincode = pincode.trim();

    // =========================
    // BUSINESS / TAX
    // =========================

    if (gst !== undefined) company.gst = gst.trim();
    if (pan !== undefined) company.pan = pan.trim();

    // =========================
// UPI PAYMENT CONFIGURATION
// =========================

if (upi !== undefined) {
  if (typeof upi.enabled === "boolean") {
    company.upi.enabled = upi.enabled;
  }

  if (upi.upi_id !== undefined) {
    company.upi.upi_id = upi.upi_id.trim();
  }

  if (upi.payee_name !== undefined) {
    company.upi.payee_name = upi.payee_name.trim();
  }
}

    // =========================
    // BRANDING
    // =========================

    if (logo !== undefined) company.logo = logo;
    if (logo_name !== undefined) company.logo_name = logo_name;
    if (letter_name !== undefined) company.letter_name = letter_name;
    if (letter_head !== undefined) company.letter_head = letter_head;

 // =========================
// POS CONFIGURATION
// =========================

// POS mode and business type are protected.
// Existing classification remains unchanged.

if (payment_mode !== undefined) {
  company.payment_mode = payment_mode;
}

    // =========================
    // PRINTER SETTINGS
    // =========================

    if (receipt_size !== undefined) {
      company.receipt_size = receipt_size;
    }

    if (barcode_label_size !== undefined) {
      company.barcode_label_size = barcode_label_size;
    }

    // =========================
    // ITEM FIELD VISIBILITY
    // =========================

    if (typeof show_size === "boolean") {
      company.show_size = show_size;
    }

    if (typeof show_bags_units === "boolean") {
      company.show_bags_units = show_bags_units;
    }

    if (typeof allow_item_wise_discount === "boolean") {
  company.allow_item_wise_discount = allow_item_wise_discount;
}

    await company.save();

    return res.status(200).json({
      success: true,
      message: "Company updated successfully",
      data: company,
    });
 } catch (error) {
  console.error("Update company error:", error);

  if (error.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }

  return res.status(500).json({
    success: false,
    message: "Failed to update company",
    error: error.message,
  });
}
};