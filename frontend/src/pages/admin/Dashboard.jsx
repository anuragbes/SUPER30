import { axiosInstance } from "@/lib/axios";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "../../App.css";
import {
  Users,
  BookOpen,
  FileText,
  Calendar,
  Shuffle,
  RotateCcw,
  Trash2,
  X,
  CheckCircle,
  XCircle,
  Activity,
  ShieldAlert,
  List,
  Settings,
  Send
} from "lucide-react";
import ActionCard from "@/components/ActionCard";
import { SkeletonStatCard, SkeletonChart } from "@/components/SkeletonCard";

export default function Dashboard() {
  const [loadingReset, setLoadingReset] = useState(false);
  const [loadingRoll, setLoadingRoll] = useState(false);
  const [loadingRemoveRoll, setLoadingRemoveRoll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState("alphabetical");
  const [removeStream, setRemoveStream] = useState("PCM");
  const [stats, setStats] = useState(null);
  const [summary, setSummary] = useState(null);
  const [dashboardError, setDashboardError] = useState(false);
  const [examDate, setExamDate] = useState("");
  const [lastDate, setLastDate] = useState("");
  const [resultDate, setResultDate] = useState("");
  const [registrationOpen, setRegistrationOpen] = useState(true);


  const COLORS = [
    "#0088FE",
    "#00C49F",
    "#FFBB28",
    "#FF8042",
    "#D7263D",
    "#6A4C93",
  ];



  const fetchExamSettings = async () => {
    try {
      const res = await axiosInstance.get(`/api/admin/exam-settings`);

      setExamDate(res.data.examDate || "");
      setLastDate(res.data.lastDateToRegister || "");
      setResultDate(res.data.resultDate || "");
      setRegistrationOpen(res.data.registrationOpen ?? true);
    } catch (error) {
      console.error("Failed to fetch exam settings:", error);
    }
  };

  const updateExamSettings = async (data) => {
    try {
      const payload = data || {
        examDate,
        lastDateToRegister: lastDate,
        resultDate,
        registrationOpen,
      };

      await axiosInstance.post(`/api/admin/exam-settings`, payload);

      toast.success("Exam settings updated!");

      // Refresh settings from backend to ensure sync
      await fetchExamSettings();
    } catch (error) {
      toast.error("Failed to update settings");
      console.error(error);
    }
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      setDashboardError(false);
      // dashboard-stats and summary-stats are independent reads (neither
      // depends on the other's result) -- fetch them concurrently. Each
      // response is applied independently (allSettled, not all) so that if
      // only one of the two fails, the other's data still reaches the UI --
      // matching the old sequential code's partial-success behavior instead
      // of discarding a response that already arrived successfully.
      const [statsResult, summaryResult] = await Promise.allSettled([
        axiosInstance.get(`/api/admin/dashboard-stats`),
        axiosInstance.get(`/api/admin/summary-stats`),
      ]);

      if (statsResult.status === "fulfilled") {
        setStats(statsResult.value.data);
      }
      if (summaryResult.status === "fulfilled") {
        setSummary(summaryResult.value.data);
      }

      // Preserve the original single-catch error contract: report a
      // failure the same way the old sequential await would have, checking
      // dashboard-stats first, then summary-stats.
      if (statsResult.status === "rejected") {
        throw statsResult.reason;
      }
      if (summaryResult.status === "rejected") {
        throw summaryResult.reason;
      }
    } catch (error) {
      if (error.response?.status !== 401) {
        toast.error("Failed to load dashboard data");
        setDashboardError(true);
      }
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
    fetchExamSettings();
  }, []);

  const resetCounter = async () => {
    if (
      !window.confirm(
        "This will reset Student ID counter to STU0001. Continue?",
      )
    )
      return;
    try {
      setLoadingReset(true);
      await axiosInstance.post(`/api/students/reset-id-counter`, null);
      toast.success(
        "Counter reset successfully. Next student will be STU0001.",
      );
    } catch {
      toast.error("Failed to reset counter");
    } finally {
      setLoadingReset(false);
    }
  };

  const generateRollNo = async () => {
    if (!order) {
      toast.warning("Please select order (alphabetical or random).");
      return;
    }

    try {
      setLoadingRoll(true);
      const payload = { order };
      await axiosInstance.post(`/api/admin/generate-rollno`, payload);
      toast.success(`Roll numbers generated successfully — order: ${order}`);
      fetchDashboardData();
    } catch {
      toast.error("Failed to generate roll numbers");
    } finally {
      setLoadingRoll(false);
    }
  };

  const removeRollNo = async () => {
  const isStream = removeStream === "PCM" || removeStream === "PCB";
  const label = removeStream;

  if (!label) {
    toast.warning("Please select a class transition or stream.");
    return;
  }

  if (
    !window.confirm(
      `Are you sure you want to remove all roll numbers for ${label}? This will clear roll numbers from both database and Google Sheet.`
    )
  ) {
    return;
  }

  try {
    setLoadingRemoveRoll(true);

    const payload = isStream
      ? { stream: removeStream }
      : { classGroup: removeStream };

    await axiosInstance.post(`/api/admin/remove-rollno`, payload);

    toast.success(`Roll numbers removed for ${label}`);
    fetchDashboardData();
  } catch (error) {
    toast.error("Failed to remove roll numbers");
    console.error(error);
  } finally {
    setLoadingRemoveRoll(false);
  }
};

  const clearDatabase = async () => {
    if (
      !window.confirm(
        "⚠️ Are you sure? All student data will be erased permanently.",
      )
    )
      return;

    try {
      setLoading(true);
      await axiosInstance.delete(`/api/admin/clear-database`);
      toast.success("All student data cleared!");
      fetchDashboardData();
    } catch {
      toast.error("Failed to clear data.");
    } finally {
      setLoading(false);
    }
  };

  const clearDate = async (dateField) => {
    let updatedData = {
      examDate,
      lastDateToRegister: lastDate,
      resultDate,
      registrationOpen,
    };

    if (dateField === "examDate") {
      setExamDate("");
      updatedData.examDate = "";
    } else if (dateField === "lastDate") {
      setLastDate("");
      updatedData.lastDateToRegister = "";
    } else if (dateField === "resultDate") {
      setResultDate("");
      updatedData.resultDate = "";
    }

    await updateExamSettings(updatedData);
    toast.success(
      `${dateField === "examDate" ? "Exam" : dateField === "lastDate" ? "Registration" : "Result"} date reset to "TO BE ANNOUNCED"`,
    );
  };

  const renderDashboardError = () => (
    <div className="flex flex-col items-center gap-3 text-center py-8 bg-card rounded-2xl border border-border">
      <p className="text-muted-foreground text-sm">Unable to load dashboard data.</p>
      <Button onClick={fetchDashboardData} variant="outline" size="sm" className="gap-2">
        <RotateCcw className="w-4 h-4" /> Retry
      </Button>
    </div>
  );

  const renderPieChart = (title, data, showLabel = true) => (
    <div className="flex flex-col bg-card rounded-2xl shadow-sm p-4 sm:p-6 border border-border hover:shadow-md transition-shadow">
      <h2 className="text-sm sm:text-base md:text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
        <Activity className="w-4 h-4 text-primary" />
        {title}
      </h2>
      {data?.length > 0 ? (
        <div className="flex justify-center w-full h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                cx="50%"
                cy="50%"
                outerRadius={80}
                innerRadius={50}
                dataKey="count"
                label={
                  showLabel ? ({ name, value }) => `${name}: ${value}` : false
                }
                labelLine={false}
              >
                {data.map((_, index) => (
                  <Cell key={index} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                formatter={(value) => `${value}`}
                contentStyle={{
                  backgroundColor: "rgba(255, 255, 255, 0.98)",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  boxShadow: "0 4px 12px rgba(0, 0, 0, 0.05)",
                }}
              />
              <Legend
                verticalAlign="bottom"
                height={36}
                wrapperStyle={{ paddingTop: "20px", fontSize: "12px" }}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm text-center py-8">
          No data available
        </p>
      )}
    </div>
  );

  return (
    <div>
      <div className="w-full min-h-dvh bg-background p-4 sm:p-6 md:p-8 pb-12 space-y-8">
        <div className="w-full max-w-7xl mx-auto space-y-10">
          
          {/* 1. GLOBAL STATUS HEADER */}
          <div className="bg-card border border-border shadow-sm rounded-2xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
              <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
                Dashboard Overview
              </h1>
              <div className="flex items-center gap-3 flex-wrap">
                <span
                  className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${
                    registrationOpen
                      ? "bg-green-100 text-green-700"
                      : "bg-red-100 text-red-700"
                  }`}
                >
                  {registrationOpen ? (
                    <CheckCircle className="w-3 h-3 mr-1" />
                  ) : (
                    <XCircle className="w-3 h-3 mr-1" />
                  )}
                  Registration {registrationOpen ? "Open" : "Closed"}
                </span>
              </div>
            </div>
            
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 border-t border-border pt-4">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Exam Date</p>
                <p className="text-sm font-medium text-foreground mt-1">{examDate || "To Be Announced"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Last Date</p>
                <p className="text-sm font-medium text-foreground mt-1">{lastDate || "To Be Announced"}</p>
              </div>
              <div className="col-span-2 md:col-span-1">
                <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Result Date</p>
                <p className="text-sm font-medium text-foreground mt-1">{resultDate || "To Be Announced"}</p>
              </div>
            </div>
          </div>

          {/* 2. SUMMARY STATISTICS SECTION */}
          <div>
            <h2 className="text-lg font-semibold text-foreground mb-4">Statistics</h2>
            {loading ? (
  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
    {Array(8).fill(0).map((_, i) => (
      <SkeletonStatCard key={i} />
    ))}
  </div>
              ) : summary ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {[
                    {
                      title: "Total Students",
                      value: summary.totalStudents || 0,
                      label: "Live",
                      icon: <Users className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "7th to 8th",
                      value: summary.classMovingCounts?.["7th to 8th"] || 0,
                      label: "Transition",
                      icon: <BookOpen className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "8th to 9th",
                      value: summary.classMovingCounts?.["8th to 9th"] || 0,
                      label: "Transition",
                      icon: <BookOpen className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "9th to 10th",
                      value: summary.classMovingCounts?.["9th to 10th"] || 0,
                      label: "Transition",
                      icon: <BookOpen className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "PCM Students",
                      value: summary.pcmCount || 0,
                      label: "Stream",
                      icon: <BookOpen className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "PCB Students",
                      value: summary.pcbCount || 0,
                      label: "Stream",
                      icon: <BookOpen className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "Admit Cards Generated",
                      value: summary.admitCardGenerated || 0,
                      label: "Ready",
                      icon: <FileText className="w-5 h-5 text-primary" />,
                    },
                    {
                      title: "Admit Cards Sent",
                      value: summary.admitCardSent || 0,
                      label: "Sent",
                      icon: <Send className="w-5 h-5 text-primary" />,
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="bg-card p-5 rounded-2xl shadow-sm border border-border flex flex-col gap-4 hover:shadow-md transition group"
                    >
                      <div className="flex justify-between items-start">
                        <div className="p-2.5 bg-primary/10 rounded-xl group-hover:bg-primary/20 transition-colors">
                          {item.icon}
                        </div>
                        <span className="text-xs font-semibold text-muted-foreground bg-muted px-2 py-1 rounded-md">
                          {item.label}
                        </span>
                      </div>

                      <div>
                        <p className="text-2xl font-bold text-foreground">
                          {item.value}
                        </p>
                        <h3 className="text-sm font-medium text-muted-foreground mt-1">
                          {item.title}
                        </h3>
                      </div>
                    </div>
                  ))}
                </div>
              ) : dashboardError ? (
                renderDashboardError()
              ) : null}
          </div>

          {/* 3. QUICK ACTIONS SECTION */}
          {/* <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => navigate("/admin/students")} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2">
              <Users size={16} /> View Students
            </Button>
            <Button onClick={() => window.open(import.meta.env.VITE_GOOGLE_SHEET_URL, "_blank")} variant="outline" className="gap-2 border-border text-foreground">
              <Download size={16} /> Export Data
            </Button>
            <Button onClick={() => navigate("/admin/posters")} variant="outline" className="gap-2 border-border text-foreground">
              <Image size={16} /> Manage Posters
            </Button>
            <Button onClick={fetchDashboardData} variant="secondary" className="gap-2 bg-muted text-foreground hover:bg-muted/80">
              <RotateCcw size={16} /> Refresh
            </Button>
          </div> */}

          {/* 4. MANAGEMENT TOOLS SECTION */}
          <div className="pt-6">
            <h2 className="text-lg font-semibold text-foreground mb-4">Management Tools</h2>
            
            <div className="space-y-8">
              {/* A. Registration Management */}
              <div>
                <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
                  <Calendar className="w-4 h-4" /> Registration Management
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  <ActionCard
                    title={registrationOpen ? "Close Registration" : "Open Registration"}
                    description="Open and Close Registration"
                    buttonLabel={registrationOpen ? "Close Registration" : "Open Registration"}
                    onClick={async () => {
                      const newValue = !registrationOpen;
                      try {
                        await axiosInstance.post(`/api/admin/exam-settings`, { examDate, lastDateToRegister: lastDate, resultDate, registrationOpen: newValue });
                        toast.success(`Registration ${newValue ? "opened" : "closed"} successfully!`);
                        setRegistrationOpen(newValue);
                        await fetchExamSettings();
                      } catch (error) {
                        toast.error("Failed to update registration status");
                        console.error(error);
                      }
                    }}
                    variant={registrationOpen ? "destructive" : "default"}
                    icon={<Users size={20} />}
                  >
                    <p className="text-xs text-muted-foreground">
                      Current Status: <strong>{registrationOpen ? "Open" : "Closed"}</strong>
                    </p>
                  </ActionCard>

                  <ActionCard
                    title="Set Exam Date"
                    description="Configure the exam schedule"
                    buttonLabel="Save Exam Date"
                    onClick={() => updateExamSettings()}
                    variant="default"
                    icon={<Calendar size={20} />}
                  >
                    <label htmlFor="examDate" className="text-sm font-medium text-foreground block">Exam Date</label>
                    <div className="flex gap-2 mt-1">
                      <Input id="examDate" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="text-sm flex-1" />
                      <Button onClick={() => clearDate("examDate")} variant="outline" className="text-xs" title="Clear date" aria-label="Clear exam date">✕</Button>
                    </div>
                  </ActionCard>

                  <ActionCard
                    title="Set Last Date"
                    description="Deadline for student registrations"
                    buttonLabel="Save"
                    onClick={() => updateExamSettings()}
                    icon={<Calendar size={20} />}
                  >
                    <label htmlFor="lastDate" className="text-sm font-medium block">Last Date</label>
                    <div className="flex gap-2 mt-1">
                      <Input id="lastDate" type="date" value={lastDate} onChange={(e) => setLastDate(e.target.value)} className="text-sm flex-1" />
                      <Button onClick={() => clearDate("lastDate")} variant="outline" className="text-xs" title="Clear date" aria-label="Clear last registration date">✕</Button>
                    </div>
                  </ActionCard>

                  <ActionCard
                    title="Set Result Date"
                    description="Date when results will be announced"
                    buttonLabel="Save"
                    onClick={() => updateExamSettings()}
                    icon={<Calendar size={20} />}
                  >
                    <label htmlFor="resultDate" className="text-sm font-medium block">Result Date</label>
                    <div className="flex gap-2 mt-1">
                      <Input id="resultDate" type="date" value={resultDate} onChange={(e) => setResultDate(e.target.value)} className="text-sm flex-1" />
                      <Button onClick={() => clearDate("resultDate")} variant="outline" className="text-xs" title="Clear date" aria-label="Clear result date">✕</Button>
                    </div>
                  </ActionCard>
                </div>
              </div>

              {/* B. Roll Number Management */}
              <div className="border-t border-border pt-8">
                <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
                  <List className="w-4 h-4" /> Roll Number Management
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <ActionCard
                    title="Generate Roll Numbers"
                    description="Assign roll numbers based on class transition and stream"
                    buttonLabel={loadingRoll ? "Generating..." : "Generate Roll Numbers"}
                    onClick={generateRollNo}
                    disabled={loadingRoll}
                    variant="default"
                    icon={<Shuffle size={20} />}
                  >
                    <label htmlFor="rollNumberOrder" className="text-sm font-medium text-foreground block">Select Order</label>
                    <select
                      id="rollNumberOrder"
                      value={order}
                      onChange={(e) => setOrder(e.target.value)}
                      className="border border-input bg-background rounded-md p-2 w-full mt-1 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      <option value="alphabetical">Alphabetical (A → Z)</option>
                      <option value="random">Random</option>
                    </select>
                  </ActionCard>

                  <ActionCard
                    title="Remove Roll Numbers"
                    description="Clear roll numbers for a specific class transition or stream"
                    buttonLabel={loadingRemoveRoll ? "Removing..." : "Remove Roll Numbers"}
                    onClick={removeRollNo}
                    disabled={loadingRemoveRoll}
                    variant="destructive"
                    icon={<X size={20} />}
                  >
                    <label
                      htmlFor="removeRollGroup"
                      className="text-sm font-medium text-foreground block"
                    >
                      Select Transition or Stream
                    </label>

                    <select
                      id="removeRollGroup"
                      value={removeStream}
                      onChange={(e) => setRemoveStream(e.target.value)}
                      className="border border-input bg-background rounded-md p-2 w-full mt-1 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      <option value="PCM">PCM</option>
                      <option value="PCB">PCB</option>
                      <option value="7th to 8th">7th to 8th</option>
                      <option value="8th to 9th">8th to 9th</option>
                      <option value="9th to 10th">9th to 10th</option>
                    </select>
                  </ActionCard>
                </div>
              </div>

              {/* C. System Configuration */}
              <div className="border-t border-border pt-8">
                <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
                  <Settings className="w-4 h-4" /> System Configuration
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <ActionCard
                    title="Open Google Sheet"
                    description="View live student registration data"
                    buttonLabel="Open Sheet"
                    onClick={() => window.open(import.meta.env.VITE_GOOGLE_SHEET_URL, "_blank")}
                    variant="default"
                    icon={<FileText size={20} />}
                  >
                    <p className="text-xs text-muted-foreground">Opens the connected Google Sheet.</p>
                  </ActionCard>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-8">
            {/* 5. ANALYTICS SECTION */}
            <div>
              <h2 className="text-lg font-semibold text-foreground mb-4">Analytics Overview</h2>
              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {Array(7).fill(0).map((_, i) => <SkeletonChart key={i} />)}
                </div>
              ) : stats ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {renderPieChart("Gender Distribution", stats.gender, true)}
                  {renderPieChart("Stream", stats.stream, true)}
                  {renderPieChart("Target Exam", stats.target, true)}
                  {renderPieChart("Class", stats.classMoving, false)}
                  {renderPieChart("Test Centre", stats.testCentre, false)}
                  {renderPieChart("Study Centre", stats.studyCentre, false)}
                  {renderPieChart("Scholarship Offered", stats.scholarship, true)}
                </div>
              ) : dashboardError ? (
                renderDashboardError()
              ) : (
                <p className="text-muted-foreground text-center py-8 bg-card rounded-2xl border border-border">No analytics data available</p>
              )}
            </div>
          </div>

          {/* 7. DANGEROUS OPERATIONS SECTION */}
          <div className="mt-12 bg-red-50/50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 rounded-2xl p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-red-700 dark:text-red-400 mb-6 flex items-center gap-2">
              <ShieldAlert className="w-5 h-5" /> Danger Zone
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ActionCard
                title="Reset Student ID"
                description="Reset Student ID counter back to STU0001"
                buttonLabel={loadingReset ? "Resetting..." : "Reset Counter"}
                onClick={resetCounter}
                disabled={loadingReset}
                variant="warning"
                icon={<RotateCcw size={20} />}
              >
                <p className="text-xs text-muted-foreground">This will reset the student ID counter back to STU0001.</p>
              </ActionCard>

              <ActionCard
                title="Clear Database"
                description="Delete all student records permanently"
                buttonLabel={loading ? "Clearing..." : "Delete All Students"}
                onClick={clearDatabase}
                disabled={loading}
                variant="destructive"
                icon={<Trash2 size={20} />}
              >
                <p className="text-xs text-muted-foreground">Permanently delete all student records. This action cannot be undone.</p>
              </ActionCard>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
