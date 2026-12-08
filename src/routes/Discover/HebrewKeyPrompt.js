const React = require('react');
const styles = require('./ClientFiltersBar.less');

// Shown only when the interface is Hebrew and no TMDB key is saved yet.
const HebrewKeyPrompt = ({ onSave }) => {
    const [value, setValue] = React.useState('');
    return (
        <div className={styles['key-prompt']}>
            <span>כדי להציג שמות סרטים וסדרות בעברית, הדבק מפתח חינמי של TMDB (themoviedb.org → Settings → API):</span>
            <input value={value} onChange={(event) => setValue(event.target.value)} placeholder={'TMDB API key'} dir={'ltr'} />
            <button disabled={value.trim().length < 10} onClick={() => onSave(value)}>שמור</button>
        </div>
    );
};

module.exports = HebrewKeyPrompt;
