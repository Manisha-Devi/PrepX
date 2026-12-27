import React from 'react';
import PropTypes from 'prop-types';
import './styles/QuestionNavigator.css';

const NavDot=React.memo(function NavDot({index,status,locked,onJump}){
 return <button key={index} className={`nav-dot ${status}`} disabled={locked} onClick={()=>onJump(index)} aria-label={`Question ${index+1}`} title={`Q${index+1} - ${status.replace("-"," ")}${locked?" (Locked)":""}`}>{index+1}</button>;
});
const QuestionNavigator = React.memo(function QuestionNavigator({
  totalQuestions,
  current,
  answers,
  review,
  onJump,
  isLocked=()=>false,
}) {
  const [selectedTypes, setSelectedTypes] = React.useState([]);

  const getStatus = (i) => {
    if (i === current) return "active";
    if (review[i] && answers[i] !== undefined) return "review-answered";
    if (review[i]) return "review";
    if (answers[i] !== undefined) return "answered";
    return "not-visited";
  };

  const countStatus = () => {
    let answered = 0,
      reviewOnly = 0,
      reviewAnswered = 0;

    for (let i = 0; i < totalQuestions; i++) {
      const isAnswered = answers[i] !== undefined;
      const isReviewed = review[i];

      if (isReviewed && isAnswered) reviewAnswered++;
      else if (isReviewed) reviewOnly++;
      else if (isAnswered) answered++;
    }

    const notVisited =
      totalQuestions - (answered + reviewOnly + reviewAnswered);

    return {
      answered,
      reviewOnly,
      reviewAnswered,
      notVisited,
      active: 1,
    };
  };

  const counts = React.useMemo(countStatus,[totalQuestions,answers,review]);
  const jumpRef=React.useRef(onJump);
  React.useLayoutEffect(()=>{jumpRef.current=onJump;},[onJump]);
  const jump=React.useCallback(i=>jumpRef.current(i),[]);

  const handleTypeToggle = (type) => {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        return prev.filter((t) => t !== type);
      } else {
        return [...prev, type];
      }
    });
  };

  const filteredIndexes = React.useMemo(()=>Array.from(
    { length: totalQuestions },
    (_, i) => i,
  ).filter((i) => {
    const status = getStatus(i);

    // If no checkboxes are selected, show all questions
    if (selectedTypes.length === 0) return true;

    // Show only selected types
    if (selectedTypes.includes("answered") && status === "answered")
      return true;
    if (selectedTypes.includes("review") && status === "review") return true;
    if (
      selectedTypes.includes("review-answered") &&
      status === "review-answered"
    )
      return true;
    if (selectedTypes.includes("not-visited") && status === "not-visited")
      return true;

    return false;
  }),[totalQuestions,current,answers,review,selectedTypes]);

  return (
    <div className="question-navigator">
      <div className="navigator-grid">
        {filteredIndexes.map(i=><NavDot key={i} index={i} status={getStatus(i)} locked={isLocked(i)} onJump={jump}/>)}
      </div>

      <div className="legend">
        <div className="legend-row">
          <span className="legend-pill current"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/></svg> Current</span>

          <label className="legend-pill review">
            <input
              type="checkbox"
              checked={selectedTypes.includes("review")}
              onChange={() => handleTypeToggle("review")}
            />
            Review ({counts.reviewOnly})
          </label>

          <label className="legend-pill answered">
            <input
              type="checkbox"
              checked={selectedTypes.includes("answered")}
              onChange={() => handleTypeToggle("answered")}
            />
            Answered ({counts.answered})
          </label>
        </div>

        <div className="legend-row">
          <label className="legend-pill review-answered">
            <input
              type="checkbox"
              checked={selectedTypes.includes("review-answered")}
              onChange={() => handleTypeToggle("review-answered")}
            />
            Review + Answered ({counts.reviewAnswered})
          </label>

          <label className="legend-pill not-visited">
            <input
              type="checkbox"
              checked={selectedTypes.includes("not-visited")}
              onChange={() => handleTypeToggle("not-visited")}
            />
            Not Visited ({counts.notVisited})
          </label>
        </div>
      </div>
    </div>
  );
});

QuestionNavigator.propTypes = {
  totalQuestions: PropTypes.number.isRequired,
  current: PropTypes.number.isRequired,
  answers: PropTypes.object.isRequired,
  review: PropTypes.object.isRequired,
  onJump: PropTypes.func.isRequired,
};

export default QuestionNavigator;