module OptimizerLoops where
import Prelude
import Control.Monad.State (State, StateT, execState, execStateT, get, modify_, put, lift)
import Control.Monad.Reader (ReaderT, runReaderT, ask)
import Data.Either (Either(..))
import Data.Foldable (for_)
import Data.Array as Array
import Effect (Effect)
import Effect.Ref as Ref

stateRec :: Int -> Int
stateRec n = execState (go n) 0 where
  go :: Int -> State Int Unit
  go 0 = pure unit
  go k = do
    s <- get
    put (s + k)
    go (k - 1)

stateFor :: Int -> Int
stateFor n = execState (for_ (Array.range 1 n) \k -> modify_ (_ + k)) 0

stateEither :: Int -> Int
stateEither n = case execStateT (go n) 0 of
  Left _ -> -1
  Right s -> s
  where
  go :: Int -> StateT Int (Either String) Unit
  go 0 = pure unit
  go k = do
    s <- get
    when (s < 0) (lift (Left "neg"))
    put (s + k)
    go (k - 1)

type App = ReaderT { step :: Int, ref :: Ref.Ref Int } Effect
appLoop :: Int -> App Unit
appLoop 0 = pure unit
appLoop k = do
  env <- ask
  lift (Ref.modify_ (_ + env.step) env.ref)
  appLoop (k - 1)

runApp :: Int -> Effect Int
runApp n = do
  ref <- Ref.new 0
  runReaderT (appLoop n) { step: 1, ref }
  Ref.read ref

class Monad m <= MonadCounter m where
  bump :: Int -> m Unit
instance MonadCounter (StateT Int (Either String)) where
  bump k = modify_ (_ + k)
poly :: forall m. MonadCounter m => Int -> m Unit
poly 0 = pure unit
poly k = bump k *> poly (k - 1)
runPoly :: Int -> Int
runPoly n = case execStateT (poly n :: StateT Int (Either String) Unit) 0 of
  Left _ -> -1
  Right s -> s

eqInts :: Array Int -> Array Int -> Boolean
eqInts a b = a == b

appendOne :: Array Int -> Array Int
appendOne xs = Array.foldl (\acc n -> acc <> [n + 1]) [] xs

snocOne :: Array Int -> Array Int
snocOne xs = Array.foldl (\acc n -> Array.snoc acc (n + 1)) [] xs

filteredAppend :: Array Int -> Array Int
filteredAppend xs = Array.foldl (\acc n -> if n < 0 then acc else acc <> [n]) [] xs

filteredSnoc :: Array Int -> Array Int
filteredSnoc xs = Array.foldl (\acc n -> if n < 0 then Array.snoc acc n else acc) [] xs
