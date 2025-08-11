import { supabase } from '../lib/supabase';
import type { UserStats, DailyProgress } from '../types';

export const getSupabaseStats = async (userId: string): Promise<UserStats> => {
  try {
    // Get user stats
    const { data: stats, error: statsError } = await supabase
      .from('user_stats')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (statsError && statsError.code !== 'PGRST116') {
      throw statsError;
    }

    // Get daily progress
    const { data: dailyProgress, error: progressError } = await supabase
      .from('daily_progress')
      .select('*')
      .eq('user_id', userId)
      .order('date', { ascending: false });

    if (progressError) {
      throw progressError;
    }

    // Convert to local format
    const userStats: UserStats = {
      totalProblems: stats?.total_problems || 0,
      correctAnswers: stats?.correct_answers || 0,
      averageTime: stats?.average_time || 0,
      currentStreak: stats?.current_streak || 0,
      longestStreak: stats?.longest_streak || 0,
      badges: stats?.badges || [],
      dailyProgress: dailyProgress?.map(p => ({
        day: Math.floor((new Date(p.date).getTime() - new Date(2025, 0, 1).getTime()) / (1000 * 60 * 60 * 24)) + 1,
        date: new Date(p.date).toDateString(),
        problemsSolved: p.problems_solved,
        correctAnswers: p.correct_answers,
        averageTime: p.average_time,
        completed: p.completed
      })) || [],
      lastPlayDate: stats?.last_play_date || ''
    };

    return userStats;
  } catch (error) {
    console.error('Error fetching stats from Supabase:', error);
    return {
      totalProblems: 0,
      correctAnswers: 0,
      averageTime: 0,
      currentStreak: 0,
      longestStreak: 0,
      badges: [],
      dailyProgress: [],
      lastPlayDate: ''
    };
  }
};

export const saveSupabaseStats = async (userId: string, stats: UserStats): Promise<void> => {
  try {
    // Update user stats
    const { error: statsError } = await supabase
      .from('user_stats')
      .upsert({
        user_id: userId,
        total_problems: stats.totalProblems,
        correct_answers: stats.correctAnswers,
        average_time: stats.averageTime,
        current_streak: stats.currentStreak,
        longest_streak: stats.longestStreak,
        badges: stats.badges,
        last_play_date: stats.lastPlayDate || null,
        updated_at: new Date().toISOString()
      });

    if (statsError) throw statsError;

    // Update daily progress
    for (const progress of stats.dailyProgress) {
      const { error: progressError } = await supabase
        .from('daily_progress')
        .upsert({
          user_id: userId,
          date: new Date(progress.date).toISOString().split('T')[0],
          problems_solved: progress.problemsSolved,
          correct_answers: progress.correctAnswers,
          average_time: progress.averageTime,
          completed: progress.completed
        });

      if (progressError) throw progressError;
    }
  } catch (error) {
    console.error('Error saving stats to Supabase:', error);
    throw error;
  }
};

export const updateSupabaseDailyProgress = async (
  userId: string, 
  stats: UserStats, 
  problemsSolved: number, 
  correctAnswers: number, 
  timeSpent: number
): Promise<UserStats> => {
  const today = new Date().toDateString();
  const todayDate = new Date().toISOString().split('T')[0];
  const dayNumber = Math.floor((Date.now() - new Date(2025, 0, 1).getTime()) / (1000 * 60 * 60 * 24)) + 1;
  
  let dailyProgress = [...stats.dailyProgress];
  const todayProgress = dailyProgress.find(p => p.date === today);
  
  if (todayProgress) {
    todayProgress.problemsSolved += problemsSolved;
    todayProgress.correctAnswers += correctAnswers;
    todayProgress.averageTime = (todayProgress.averageTime + timeSpent) / 2;
    todayProgress.completed = todayProgress.problemsSolved >= 10;
  } else {
    dailyProgress.push({
      day: dayNumber,
      date: today,
      problemsSolved,
      correctAnswers,
      averageTime: timeSpent,
      completed: problemsSolved >= 10
    });
  }
  
  // Update streak
  let currentStreak = 0;
  const sortedProgress = dailyProgress.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  
  for (const progress of sortedProgress) {
    if (progress.completed) {
      currentStreak++;
    } else {
      break;
    }
  }
  
  const updatedStats: UserStats = {
    ...stats,
    dailyProgress,
    currentStreak,
    longestStreak: Math.max(stats.longestStreak, currentStreak),
    lastPlayDate: today
  };

  // Save to Supabase
  try {
    await saveSupabaseStats(userId, updatedStats);
  } catch (error) {
    console.error('Error updating daily progress in Supabase:', error);
  }

  return updatedStats;
};