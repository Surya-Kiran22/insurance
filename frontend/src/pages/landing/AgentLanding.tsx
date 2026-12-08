import Landing, { type LandingData } from "../../components/landing/Landing";

const data: LandingData = {
  eyebrow: "For agents",
  title: "Register as an insurance agent",
  lead: "Upload your documents once. Our team verifies them and keeps you updated by email at every step.",
  primary: { label: "Register as agent", to: "/register/agent" },
  secondary: { label: "Sign in", to: "/login" },
  features: [
    { title: "Everything in one form", text: "Your details, associations, companies, achievements, education, bio and experience, saved as you type." },
    { title: "Clear photo checks", text: "Blurry photos are rejected on the spot, so you do not wait days to find out." },
    { title: "Optional ID and bank details", text: "PAN, Aadhaar and bank details are optional. Add them if you wish." },
    { title: "Track every step", text: "See whether you are with document check, supervisor or manager, and correct anything that is marked." },
  ],
  stepsTitle: "From form to approval",
  steps: [
    { title: "Fill in the form", text: "Use a phone or computer. You can come back, your entries are kept on your device." },
    { title: "Verify your email", text: "Open the link we send you." },
    { title: "Document check", text: "A clerk checks each detail and document and flags anything to fix." },
    { title: "Supervisor and manager approval", text: "Two levels of approval, then your application is marked approved." },
  ],
  faq: [
    { q: "Which documents are required?", a: "Education document, profile picture and signature. PAN, Aadhaar and bank proof are optional; if you give an account number, bank proof is needed." },
    { q: "How should I take the photos?", a: "Use good light, keep the camera steady and fill the frame. Photos that are not sharp are refused." },
    { q: "Who can see my documents?", a: "Only staff handling your application. Views are watermarked with their name and recorded." },
    { q: "What if something is wrong?", a: "You get an email and a list of marked items on your account page. Fix them and send for review." },
  ],
  closing: "Start your agent registration",
};

export default function AgentLanding() { return <Landing d={data} />; }
