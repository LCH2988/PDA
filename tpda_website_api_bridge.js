/**
 * ============================================================================
 * 台灣帕金森病友權益促進會 (TPDA) — 官網前端與 GAS 後端自動串接橋接腳本
 * 檔案：tpda_website_api_bridge.js
 * 使用方式：於官網 index.html </body> 前加入
 *   <script src="tpda_website_api_bridge.js"></script>
 * 功能：自動同步 AI 每日排程課程、心聲/打氣牆、活力揪團、徵信名錄與後台日誌
 * ============================================================================
 */
(function () {
  const GAS_URL = "https://script.google.com/macros/s/AKfycbyLlmBiKwoa-EHxWhQjUSDBu0w7r1ti5njUbF0RItor6tqYPTx57NFYx-Lf8-1ZoMo2Jw/exec";

  async function postGas(payload) {
    const res = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    return await res.json();
  }

  async function getGas(action) {
    const res = await fetch(`${GAS_URL}?action=${encodeURIComponent(action)}`);
    return await res.json();
  }

  // 1. 載入 AI 每日自動排程課程與雲端公開資料
  async function syncFromCloud() {
    try {
      const [daily, walls, meetups, donations, syncLogs] = await Promise.all([
        getGas("publicDailyContent").catch(() => null),
        getGas("publicWalls").catch(() => null),
        getGas("publicMeetups").catch(() => null),
        getGas("publicDonations").catch(() => null),
        getGas("publicSyncLogs").catch(() => null)
      ]);

      // 覆寫今日 AI 排程學堂與復健課程
      if (daily && daily.ok && daily.hasAiData) {
        if (daily.schoolLessons && typeof SCHOOL_LESSONS_DB === "object") {
          Object.keys(daily.schoolLessons).forEach(k => {
            if (daily.schoolLessons[k] && daily.schoolLessons[k].length) {
              SCHOOL_LESSONS_DB[k] = daily.schoolLessons[k];
            }
          });
          if (typeof renderSchoolLesson === "function") renderSchoolLesson();
        }
        if (daily.rehabCourses && typeof AI_REHAB_COURSES === "object") {
          Object.keys(daily.rehabCourses).forEach(k => {
            if (daily.rehabCourses[k] && daily.rehabCourses[k].length) {
              AI_REHAB_COURSES[k] = daily.rehabCourses[k];
            }
          });
          if (typeof renderRehabCourse === "function") renderRehabCourse();
        }
      }

      if (typeof userStats === "object") {
        if (walls && walls.ok) {
          if (walls.empathyPosts && walls.empathyPosts.length) userStats.empathyPosts = walls.empathyPosts;
          if (walls.cheers && walls.cheers.length) userStats.cheers = walls.cheers;
        }
        if (meetups && meetups.ok && meetups.meetups && meetups.meetups.length) {
          userStats.meetups = meetups.meetups;
        }
        if (donations && donations.ok && donations.donations && donations.donations.length) {
          userStats.donations = donations.donations;
        }
        if (syncLogs && syncLogs.ok && syncLogs.logs && syncLogs.logs.length) {
          userStats.backendLogs = syncLogs.logs.map(l => ({
            ...l,
            badgeColor: l.targetSystem.indexOf("志工") >= 0
              ? "bg-purple-100 text-purple-900"
              : (l.targetSystem.indexOf("會費") >= 0 ? "bg-emerald-100 text-emerald-900" : "bg-blue-100 text-brand-navy")
          }));
        }
        if (typeof renderEmpathyWall === "function") renderEmpathyWall();
        if (typeof renderCheerWall === "function") renderCheerWall();
        if (typeof renderMeetups === "function") renderMeetups();
        if (typeof renderDonations === "function") renderDonations(userStats.donations);
        if (typeof renderBackendLogs === "function") renderBackendLogs();
      }
    } catch (err) {
      console.warn("雲端資料同步略過，維持本機預設資料", err);
    }
  }

  // 2. 包裝官網表單與互動函式，背景同步至 GAS 後端
  window.addEventListener("load", () => {
    syncFromCloud();

    const origOnlineDonate = window.handleOnlineDonate;
    if (typeof origOnlineDonate === "function") {
      window.handleOnlineDonate = function (e) {
        const payload = {
          action: "submitOnlineDonate",
          amount: Number(document.getElementById("don-amount")?.value || 1200),
          purpose: document.getElementById("don-purpose")?.value || "",
          receiptType: document.getElementById("don-receipt-type")?.value || "",
          name: document.getElementById("don-name")?.value || "",
          contact: document.getElementById("don-contact")?.value || "",
          publicConsent: !!document.getElementById("don-public-consent")?.checked
        };
        origOnlineDonate(e);
        postGas(payload).catch(() => {});
      };
    }

    const origMemberJoin = window.handleMemberJoin;
    if (typeof origMemberJoin === "function") {
      window.handleMemberJoin = function (e) {
        const payload = {
          action: "submitMemberJoin",
          memType: document.getElementById("mem-type")?.value || "",
          name: document.getElementById("mem-name")?.value || "",
          phone: document.getElementById("mem-phone")?.value || ""
        };
        origMemberJoin(e);
        postGas(payload).catch(() => {});
      };
    }

    const origVolunteerJoin = window.handleVolunteerJoin;
    if (typeof origVolunteerJoin === "function") {
      window.handleVolunteerJoin = function (e) {
        const payload = {
          action: "submitVolunteerJoin",
          name: document.getElementById("vol-name")?.value || "",
          phone: document.getElementById("vol-phone")?.value || "",
          group: document.getElementById("vol-group")?.value || "",
          timeSlot: document.getElementById("vol-time")?.value || ""
        };
        origVolunteerJoin(e);
        postGas(payload).catch(() => {});
      };
    }

    const origServiceDesk = window.handleServiceDeskSubmit;
    if (typeof origServiceDesk === "function") {
      window.handleServiceDeskSubmit = function (e) {
        const payload = {
          action: "submitServiceDesk",
          type: document.getElementById("srv-type")?.value || "",
          name: document.getElementById("srv-name")?.value || "",
          contact: document.getElementById("srv-contact")?.value || "",
          desc: document.getElementById("srv-desc")?.value || ""
        };
        origServiceDesk(e);
        postGas(payload).catch(() => {});
      };
    }

    const origReflection = window.handleSchoolReflectionSubmit;
    if (typeof origReflection === "function") {
      window.handleSchoolReflectionSubmit = function (e) {
        const payload = {
          action: "submitEmpathyPost",
          role: document.getElementById("ref-role")?.value || "",
          nickname: document.getElementById("ref-nickname")?.value || "",
          topic: document.getElementById("ref-topic")?.value || "",
          message: document.getElementById("ref-message")?.value || ""
        };
        origReflection(e);
        postGas(payload).catch(() => {});
      };
    }

    const origCheer = window.handleCheerSubmit;
    if (typeof origCheer === "function") {
      window.handleCheerSubmit = function (e) {
        const payload = {
          action: "submitCheer",
          nickname: document.getElementById("cheer-nickname")?.value || "",
          message: document.getElementById("cheer-message")?.value || ""
        };
        origCheer(e);
        postGas(payload).catch(() => {});
      };
    }
  });
})();
