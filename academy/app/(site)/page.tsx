import { JsonLd } from "@/components/seo/json-ld";
import { HomeCourses } from "@/components/home/courses/home-courses";
import { HomeExperience } from "@/components/home/experience/home-experience";
import { HomeHero } from "@/components/home/hero/home-hero";
import { HomeImpact } from "@/components/home/impact/home-impact";
import { HomePartners } from "@/components/home/partners/home-partners";
import { WhyHuzali } from "@/components/home/why-huzali/why-huzali";
import { contactEmail, contactPhone } from "@/lib/contact";
import { siteDescription, siteName, siteUrl } from "@/lib/site";

/* The Academy for search engines: confirmed facts only (no address yet). */
const academy = {
  "@type": "EducationalOrganization",
  name: siteName,
  url: siteUrl,
  logo: `${siteUrl}/brand/icon-512.png`,
  description: siteDescription,
  email: contactEmail.display,
  telephone: contactPhone.display,
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={academy} />
      <HomeHero />
      <HomeCourses />
      <WhyHuzali />
      <HomeExperience />
      <HomePartners />
      <HomeImpact />
    </>
  );
}
