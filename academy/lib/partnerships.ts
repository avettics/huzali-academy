import {
  Building2,
  Camera,
  HeartHandshake,
  Landmark,
  MonitorSmartphone,
  Scissors,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";

/*
 * Kinds of partner the Academy invites: NOT existing or confirmed
 * partners; don't present them as such. Shown on /partnerships and offered
 * as "Type of partner" on the request form.
 */

export type PartnerCategory = {
  title: string;
  description: string;
  icon: LucideIcon;
};

export const partnerCategories: PartnerCategory[] = [
  {
    title: "NGOs & CBOs",
    description: "Beneficiary mobilisation and targeted access.",
    icon: Users,
  },
  {
    title: "Corporate & CSR",
    description: "Cohort and programme sponsorship.",
    icon: Building2,
  },
  {
    title: "Beauty Brands",
    description: "Products, masterclasses and technical exposure.",
    icon: Sparkles,
  },
  {
    title: "Salons, Spas & Hotels",
    description: "Internships, attachments and employment.",
    icon: Scissors,
  },
  {
    title: "Finance & Fintech",
    description: "Financial literacy and business readiness.",
    icon: Landmark,
  },
  {
    title: "Mentors & Counsellors",
    description: "Confidence, wellbeing and career direction.",
    icon: HeartHandshake,
  },
  {
    title: "Fashion, Media & Creatives",
    description: "Portfolios and industry exposure.",
    icon: Camera,
  },
  {
    title: "Technology Partners",
    description: "Digital operations and programme infrastructure.",
    icon: MonitorSmartphone,
  },
];
