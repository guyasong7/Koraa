"use client";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/lib/toast";
import PageTitle from "@/components/PageTitle";
import dynamic from "next/dynamic";

const VerificationWizard = dynamic(() => import("@/components/VerificationWizard"), { ssr: false });

export default function VerifyPage() {
  const router = useRouter();
  const { fetchMe } = useAuthStore();

  const handleComplete = async (data: any) => {
    // Refresh the auth store so the verified badge updates.
    try {
      await fetchMe();
    } catch (err) {
      console.error("Failed to refresh user:", err);
    }

    const verificationStatus = data?.verification_status;

    if (verificationStatus === "Approved") {
      toast.success("Identity verified successfully!");
    } else if (verificationStatus === "Pending" || verificationStatus === "In Review") {
      toast.success("Documents submitted! We'll email you once your identity is approved.");
    } else if (verificationStatus === "Declined" || verificationStatus === "Refused") {
      toast.error("Verification failed. Review the feedback and try again.");
    }
  };

  const handleClose = () => {
    router.push("/dashboard/settings?tab=identity");
  };

  return (
    <div className="w-full">
      <PageTitle title="Verify Identity | Koraa" />
      <VerificationWizard
        onComplete={handleComplete}
        onClose={handleClose}
        fullPage
      />
    </div>
  );
}
