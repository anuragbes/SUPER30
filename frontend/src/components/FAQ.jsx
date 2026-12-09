import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { HelpCircle } from "lucide-react";

const faqItems = [
  {
    id: "faq-1",
    question: "What is SBTSE (UDAAN) and what does it offer?",
    answer:
      "SBTSE (UDAAN) is a foundation scholarship programme by British English School offering scholarships of up to 100% for students of Classes 8, 9, 10, 11 and 12 who aspire to excel in JEE Advanced, JEE Main, Olympiads such as IOQM and INPhO, and NEET (UG).",
  },
  {
    id: "faq-2",
    question: "Who is eligible to appear for SBTSE (UDAAN)?",
    answer:
      "Students moving to Class 8th, 9th, 10th, 11th and 12th are eligible to take the SBTSE (UDAAN) 2027. They will be eligible for admission in courses starting in the next academic year 2027.",
  },
  {
    id: "faq-5",
    question: "What is the syllabus for the exam?",
    answer:
      "For students moving to Classes 8th, 9th and 10th: Physics, Chemistry, Mathematics, Biology and Mental Ability based on the syllabus of their respective current classes (up to Class 10th).\n\nFor students moving to Classes 11th and 12th: PCM/PCB subjects based on the syllabus of their respective current classes.",
  },
  {
    id: "faq-3",
    question: "Is there any fee for SBTSE (UDAAN)?",
    answer:
      "SBTSE (UDAAN) is completely free and there is no fee. You can register for it online and appear for the exam on the given date.",
  },
  {
    id: "faq-4",
    question: "What are the benefits of taking SBTSE (UDAAN)?",
    answer:
      "Students are eligible for up to 100% scholarships (Tuition Fee for Advanced Study + Hostel Fee), making it an excellent opportunity to access top-notch education in a school system.",
  },
  {
    id: "faq-11",
    question: "When will the commencement of classes take place?",
    answer:
      "Classes commence from the 1st week of July, and separate faculties for Science and Math will be provided for advanced study, which will help in obtaining the best ranks.\nSeparate materials will be provided according to JEE, NEET and Olympiads.",
  },
  {
    id: "faq-12",
    question: "Are there any prizes in addition to scholarships?",
    answer:
      "Top performers will be rewarded with exciting prizes like Smartwatches, Tablets, etc., making it a unique and early launchpad for future engineers, doctors and scientists.",
  },
];

export default function FAQ() {
  return (
    <section className="py-6 sm:py-12 bg-gray-50">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 lg:px-8">
        {/* Title */}
        <div className="flex items-center gap-3 mb-6 sm:mb-10">
          <div className="p-2 rounded-lg bg-primary/10">
            <HelpCircle className="w-5 h-5 text-primary" />
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-[hsl(var(--section-title))]">
            Frequently Asked Questions
          </h2>

          <div className="flex-1 h-px bg-border ml-4" />
        </div>

        <Accordion
          type="single"
          collapsible
          className="w-full space-y-3 sm:space-y-4"
        >
          {faqItems.map((item) => (
            <AccordionItem
              key={item.id}
              value={item.id}
              className="bg-white border border-gray-200 rounded-lg px-3 sm:px-6 py-1.5 sm:py-2 shadow-sm"
            >
              <AccordionTrigger className="text-sm sm:text-lg font-semibold text-gray-900 hover:no-underline">
                {item.question}
              </AccordionTrigger>

              <AccordionContent className="whitespace-pre-line text-xs sm:text-base text-gray-700 pt-1.5 pb-3 sm:pt-2 sm:pb-4">
                {item.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
