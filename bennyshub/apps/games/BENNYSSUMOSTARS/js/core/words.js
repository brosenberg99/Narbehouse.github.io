/* Benny's Sumo Stars: what the game says about a bout.
   Pure functions from rule results to short spoken lines. Short matters: these are read aloud at every step. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./bout.js'));
  else (root.SUMO = root.SUMO || {}).words = factory(root.SUMO.bout);
})(typeof self !== 'undefined' ? self : this, function (bout) {
  'use strict';

  const steps = n => (n === 1 ? 'one step' : n + ' steps');

  // Spoken when an exchange opens: where things stand, what the opponent shows, and (Gentle) a good answer.
  function tell(view) {
    const parts = [];
    if (view.lastStand === 'you') parts.push('Last stand! Win this one to escape.');
    else if (view.lastStand === 'opp') parts.push('They are on the edge!');
    else if (view.final) parts.push('Final exchange.');
    parts.push(view.tell.text + '.');
    if (view.hint) parts.push(bout.MOVE_LABELS[view.hint] + ' would work.');
    return parts.join(' ');
  }

  // Spoken after the pick resolves.
  function outcome(res, oppName) {
    const parts = [];
    const ground = Math.abs(res.dPos);
    if (res.winner === 'tie') {
      if (res.held) parts.push(res.youMove === bout.ANSWER[res.oppMove] ? oppName + ' holds firm.' : 'You hold firm.');
      if (!res.by) parts.push('You circle each other.');
      else parts.push('A clash! ' + (res.by === 'you' ? 'You gain a step.' : 'They gain a step.'));
    } else if (res.winner === 'you') {
      if (res.youMove === 'push') parts.push('Your push lands! Forward ' + steps(ground) + '.');
      else if (res.youMove === 'throw') parts.push('Your throw rocks them! They lose balance.');
      else parts.push('You slip aside! They stumble.');
    } else {
      if (res.oppMove === 'push') parts.push('Their push lands. Back ' + steps(ground) + '.');
      else if (res.oppMove === 'throw') parts.push('They throw you off balance.');
      else parts.push('They slip aside. You stumble.');
    }
    if (res.escaped && !res.over) parts.push(res.winner === 'you' ? 'A great escape!' : 'They escape!');
    if (!res.over) {
      if (res.lastStandNext === 'you') parts.push('You catch yourself on the edge!');
      else if (res.lastStandNext === 'opp') parts.push('They catch themselves on the edge!');
      else if (res.bal.you === 1 && res.lost.you) parts.push('You are wobbling.');
      else if (res.bal.opp === 1 && res.lost.opp) parts.push('They are wobbling.');
    }
    return parts.join(' ');
  }

  // Spoken when the bout ends.
  function result(over, oppName) {
    const how = over.name + ', ' + over.sumo + '.';
    return over.winner === 'you' ? 'You win! ' + how : oppName + ' wins this one. ' + how;
  }

  function meter(grade) {
    return { perfect: 'Perfect!', good: 'Good power.', near: 'A little off.', off: 'Weak, but it counts.' }[grade];
  }

  // The ring in words, for the screen's status line: "You hold 7 of 10."
  function ring(pos) {
    if (pos === 0) return 'Centre of the ring';
    const n = Math.abs(pos);
    return (pos > 0 ? 'You are ' : 'They are ') + steps(n) + ' ahead';
  }

  return { tell, outcome, result, meter, ring };
});
