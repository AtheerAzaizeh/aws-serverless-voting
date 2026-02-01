import React, { useState, useEffect, useRef } from 'react';
import { Bar } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend } from 'chart.js';
import { Box, Paper, Typography, Chip } from '@mui/material';
import { Wifi, WifiOff } from '@mui/icons-material';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

const AdminPage = () => {
  const [votes, setVotes] = useState({ Linux: 0, Windows: 0, Mac: 0 });
  const [connected, setConnected] = useState(false);
  const ws = useRef(null);

  useEffect(() => {
    const wsUrl = import.meta.env.VITE_WS_URL;
    ws.current = new WebSocket(wsUrl);

    ws.current.onopen = () => {
      console.log("Admin Connected");
      setConnected(true);
    };

    ws.current.onclose = () => {
      console.log("Admin Disconnected");
      setConnected(false);
    };
    
    ws.current.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.os) {
          setVotes(prev => ({
            ...prev,
            [data.os]: prev[data.os] + 1
          }));
      }
    };

    return () => ws.current.close();
  }, []);

  const chartData = {
    labels: ['Linux', 'Windows', 'Mac'],
    datasets: [{
      label: 'Real-Time Votes',
      data: [votes.Linux, votes.Windows, votes.Mac],
      backgroundColor: ['#fca311', '#00a8e8', '#e5e5e5'],
      borderRadius: 4,
    }]
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: { color: '#fff' }
      },
      title: {
        display: false,
      }
    },
    scales: {
      y: {
        ticks: { color: '#ccc' },
        grid: { color: '#333' }
      },
      x: {
        ticks: { color: '#ccc' },
        grid: { display: false }
      }
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4 }}>
        <Typography variant="h4" component="h1">
          Live Admin Dashboard
        </Typography>
        <Chip 
          icon={connected ? <Wifi /> : <WifiOff />} 
          label={connected ? "Live" : "Disconnected"} 
          color={connected ? "success" : "error"} 
          variant="outlined"
        />
      </Box>
      
      <Paper 
        sx={{ 
          p: 3, 
          height: '60vh', 
          backgroundColor: '#1e1e1e', 
          borderRadius: 2,
          boxShadow: 4
        }}
      >
        <Bar data={chartData} options={chartOptions} />
      </Paper>
    </Box>
  );
};

export default AdminPage;
