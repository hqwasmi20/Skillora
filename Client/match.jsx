import React, { useState } from "react";
import { createRoot } from "react-dom/client";

  const LANDING_SKILLS = [
    { id: "py", label: "Python" },
    { id: "ui", label: "تصميم الواجهات" },
    { id: "en", label: "الإنجليزي" },
    { id: "gt", label: "الجيتار" },
    { id: "xl", label: "Excel" }
  ];

  const LANDING_PEOPLE = {
    ui: { name: "يوسف العجارمة", initial: "ي", tint: "var(--lime)", uni: "تصميم جرافيك" },
    en: { name: "لينا حنا", initial: "ل", tint: "var(--coral)", uni: "اللغات والترجمة" },
    gt: { name: "ماجي الحوراني", initial: "م", tint: "var(--violet-pale)", uni: "الموسيقى" },
    xl: { name: "كريم زيدان", initial: "ك", tint: "var(--lime)", uni: "نظم المعلومات" },
    py: { name: "نور فهد", initial: "ن", tint: "var(--coral)", uni: "علم الحاسوب" }
  };

  const LANDING_SCORES = { py: "94%", ui: "91%", en: "88%", gt: "86%", xl: "90%" };


function MatchExample() {
  const [teach, setTeach] = useState("py");
  const [learn, setLearn] = useState("ui");
  const person = LANDING_PEOPLE[learn];
  const score = LANDING_SCORES[teach];
  const label = id => LANDING_SKILLS.find(skill => skill.id === id).label;

  function choices(group) {
    const [selected, other, select] = group === "teach"
      ? [teach, learn, setTeach] : [learn, teach, setLearn];
    return (
      <div className="choice-row" id={group + "Choices"}>
        {LANDING_SKILLS.map(({id, label}) => (
          <button key={id} type="button" disabled={id === other}
            className={id === other ? "choice is-taken" : "choice"}
            data-landing-group={group} data-landing-skill={id}
            aria-pressed={id === selected} onClick={() => select(id)}>
            {label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <>
        <div className="match-card-head">
          <p className="match-title">مثال على التطابق</p>
          <span className="match-hint">جرّب الاختيار</span>
        </div>
        <div className="choice-group" data-group="teach">
          <p className="choice-label">أنا أعلّم</p>
          {choices("teach")}
        </div>
        <div className="choice-group" data-group="learn">
          <p className="choice-label">وبدي أتعلّم</p>
          {choices("learn")}
        </div>
        <div className="match-result">
          <div className="match-person" aria-live="polite">
            <span className="match-avatar" id="matchAvatar" style={{background: person.tint}}>{person.initial}</span>
            <div className="match-person-info">
              <p className="match-name" id="matchName">{person.name}</p>
              <p className="match-desc" id="matchDesc">يقدّم {label(learn)} · يتعلّم {label(teach)}</p>
            </div>
            <div className="match-score-box">
              <p className="match-score" id="matchScore">{score}</p>
              <p className="match-score-label">تطابق</p>
            </div>
          </div>
          <div className="progress"><div className="progress-fill" id="matchBar" style={{width: score}}></div></div>
          <button type="button" className="btn btn-lime btn-block" data-start-exchange="">ابحث عن شريك</button>
        </div>
    </>
  );
}

createRoot(document.querySelector(".match-card")).render(<MatchExample />);
