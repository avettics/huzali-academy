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
    description:
      "Mobilising beneficiaries and opening targeted access to training.",
    icon: Users,
  },
  {
    title: "Corporate & CSR",
    description:
      "Sponsoring cohorts and programmes that widen access to training.",
    icon: Building2,
  },
  {
    title: "Beauty Brands",
    description:
      "Products, masterclasses and technical exposure for our students.",
    icon: Sparkles,
  },
  {
    title: "Salons, Spas & Hotels",
    description:
      "Internships, attachments and employment opportunities for students.",
    icon: Scissors,
  },
  {
    title: "Finance & Fintech",
    description:
      "Financial literacy and business readiness for aspiring entrepreneurs.",
    icon: Landmark,
  },
  {
    title: "Mentors & Counsellors",
    description:
      "Guidance that builds confidence, wellbeing and career direction.",
    icon: HeartHandshake,
  },
  {
    title: "Fashion, Media & Creatives",
    description:
      "Portfolio building and industry exposure for creative talent.",
    icon: Camera,
  },
  {
    title: "Technology Partners",
    description:
      "Digital tools and infrastructure that support our programmes.",
    icon: MonitorSmartphone,
  },
];
