import React, { useState, useEffect } from 'react';
import FingerprintJS from '@fingerprintjs/fingerprintjs';
import { 
  Typography, 
  Grid, 
  Card, 
  CardActionArea, 
  CardContent, 
  CircularProgress, 
  Alert, 
  Box,
  Snackbar 
} from '@mui/material';
import { LaptopChromebook, Window, Apple } from '@mui/icons-material';

const VotePage = () => {
  const [fp, setFp] = useState(null);
  const [status, setStatus] = useState("idle");
  const [openSnackbar, setOpenSnackbar] = useState(false);
  const [hasVoted, setHasVoted] = useState(() => localStorage.getItem('voted') === 'true');

  useEffect(() => {
    const loadFp = async () => {
      const agent = await FingerprintJS.load();
      const result = await agent.get();
      setFp(result.visitorId);
    };
    loadFp();
  }, []);

  const castVote = async (os) => {
    if (!fp || hasVoted || status === "loading") return;
    setStatus("loading");

    try {
      const apiUrl = import.meta.env.VITE_API_URL + 'vote';
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ os: os, deviceId: fp })
      });
      
      if (res.ok) {
        setStatus("success");
        setHasVoted(true);
        localStorage.setItem('voted', 'true');
        setOpenSnackbar(true);
      } else {
        setStatus("error");
      }
    } catch (e) {
      console.error("Vote Error:", e);
      setStatus("error");
    }
  };

  const handleCloseSnackbar = () => {
    setOpenSnackbar(false);
  };

  const OptionCard = ({ label, icon, os }) => (
    <Grid item xs={12} sm={4}>
      <Card 
        sx={{ 
          height: '100%', 
          display: 'flex', 
          flexDirection: 'column',
          transition: 'transform 0.2s',
          opacity: hasVoted ? 0.6 : 1,
          '&:hover': {
            transform: hasVoted ? 'none' : 'scale(1.05)',
            boxShadow: hasVoted ? 1 : 6
          }
        }}
      >
        <CardActionArea 
          onClick={() => castVote(os)} 
          disabled={!fp || status === "loading" || hasVoted}
          sx={{ flexGrow: 1, p: 4, textAlign: 'center' }}
        >
          <Box sx={{ mb: 2 }}>
            {icon}
          </Box>
          <Typography variant="h5" component="div">
            {label}
          </Typography>
        </CardActionArea>
      </Card>
    </Grid>
  );

  return (
    <Box sx={{ flexGrow: 1, textAlign: 'center' }}>
      <Typography variant="h3" component="h1" gutterBottom sx={{ mb: 6 }}>
        {hasVoted ? "Submission Received" : "Vote for your favorite OS"}
      </Typography>

      {hasVoted ? (
        <Box sx={{ mb: 4 }}>
          <Alert severity="success" sx={{ mb: 2, justifyContent: 'center' }}>
            Thank you! You have already cast your vote.
          </Alert>
          <Typography variant="body1" color="text.secondary">
            Results will be updated in real-time on the dashboard.
          </Typography>
        </Box>
      ) : (
        <>
          {status === "loading" && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mb: 4 }}>
              <CircularProgress />
            </Box>
          )}

          {status === "error" && (
            <Alert severity="error" sx={{ mb: 4 }}>
              Something went wrong. Please try again.
            </Alert>
          )}

          <Grid container spacing={4} justifyContent="center">
            <OptionCard 
              label="Linux" 
              os="Linux" 
              icon={<LaptopChromebook sx={{ fontSize: 60, color: '#fca311' }} />} 
            />
            <OptionCard 
              label="Windows" 
              os="Windows" 
              icon={<Window sx={{ fontSize: 60, color: '#00a8e8' }} />} 
            />
            <OptionCard 
              label="Mac" 
              os="Mac" 
              icon={<Apple sx={{ fontSize: 60, color: '#e5e5e5' }} />} 
            />
          </Grid>
        </>
      )}

      <Snackbar open={openSnackbar} autoHideDuration={6000} onClose={handleCloseSnackbar}>
        <Alert onClose={handleCloseSnackbar} severity="success" sx={{ width: '100%' }}>
          Your vote has been recorded!
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default VotePage;
